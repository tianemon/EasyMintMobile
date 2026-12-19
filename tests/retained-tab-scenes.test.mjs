import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const source = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8');
const code = ts.transpileModule(source('src/components/RetainedTabScenes.tsx'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

function mount() {
  const exports = {};
  let state, effect, compared;
  const jsx = (type, props, key) => ({ type, props, key });
  const modules = {
    react: {
      Activity: 'Activity',
      memo: (fn, isEqual) => { compared = isEqual; return fn; },
      useState: initial => [state ?? initial, value => { state = value; }],
      useLayoutEffect: fn => { effect = fn; },
    },
    'react/jsx-runtime': { jsx },
    'react-native': { StyleSheet: { absoluteFill: 'fill' }, View: 'View' },
  };
  vm.runInNewContext(code, { exports, require: key => modules[key] });
  const scenes = { mibo: 'mibo', project: 'visible project page', 'cloud-assets': 'assets' };
  const render = (active, nextScenes = scenes) => {
    const list = Array.from(exports.RetainedTabScenes({ active, scenes: nextScenes })).filter(Boolean);
    effect();
    return list;
  };
  return { render, compared, scenes };
}

test('creates no unvisited tab and keeps stable keys for visited native trees', () => {
  const { render } = mount();
  const one = render('mibo');
  assert.deepEqual(one.map(node => node.key), ['mibo']);
  const two = render('project');
  assert.deepEqual(two.map(node => node.key), ['mibo', 'project']);
  assert.equal(two[0].type, one[0].type);
  const scene = two[0].type(two[0].props);
  assert.equal(scene.type, 'Activity');
  assert.equal(scene.props.mode, 'hidden');
  assert.equal(scene.props.children.props.pointerEvents, 'none');
  assert.equal(scene.props.children.props.importantForAccessibility, 'no-hide-descendants');
  assert.deepEqual(render('mibo').map(node => [node.key, node.type(node.props).props.mode]), [['mibo', 'visible'], ['project', 'hidden']]);
  assert.deepEqual(render(null).map(node => [node.key, node.type(node.props).props.mode]), [['mibo', 'hidden'], ['project', 'hidden']]);
  assert.deepEqual(render('cloud-assets').map(node => node.key), ['mibo', 'project', 'cloud-assets']);
});

test('background data does not rerender the hidden screen, and return receives the new active route', () => {
  const { render, compared, scenes } = mount();
  render('project');
  const example = render('mibo')[1];
  const next = { ...scenes, project: 'home: old PC was disconnected' };
  const offscreen = render('mibo', next)[1];
  assert.equal(compared(example.props, offscreen.props), true);
  const foreground = render('project', next)[1];
  assert.equal(compared(example.props, foreground.props), false);
  assert.equal(foreground.type(foreground.props).props.children.props.children, next.project);
});

test('a hidden page clears native preview state; microphone and read-receipt effects are not lifted', () => {
  const screen = source('src/screens/MiBoScreen.tsx');
  assert.match(screen, /useLayoutEffect\(\(\) => \(\) => \{[\s\S]*?\+\+surfaceEpoch\.current;[\s\S]*?setPreview\(undefined\)/);
  assert.match(screen, /surfaceEpoch\.current === epoch/);
  assert.match(screen, /return \(\)=>\{subscription\.remove\(\);dictation\.cancel\(\);\}/);
  assert.match(screen, /if \(!chatActive \|\|[\s\S]*?void mibo\.markRead\(\)/);
  assert.match(source('src/mibo/MiBoLiveCall.tsx'), /return\(\)=>\{gone\.current=true;stop\(\);\}/);
});
