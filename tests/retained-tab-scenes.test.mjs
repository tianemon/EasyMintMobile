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
      Activity: 'Activity', useMemo: make => make(),
      memo: (fn, isEqual) => { compared = isEqual; return fn; },
      useState: initial => [state ?? initial, value => { state = value; }],
      useLayoutEffect: fn => { effect = fn; },
    },
    'react/jsx-runtime': { jsx },
    'react-native': { StyleSheet: { absoluteFill: 'fill', create: s => s }, View: 'View', Animated: { View: 'AnimatedView' } },
  };
  vm.runInNewContext(code, { exports, require: key => modules[key] });
  const scenes = { mibo: 'mibo', project: 'visible project page', 'cloud-assets': 'assets' };
  const render = (active, nextScenes = scenes, motion = {}) => {
    const position = { interpolate: config => config };
    const strip = exports.RetainedTabScenes({ active, scenes: nextScenes, position, dragWidth: 0, ...motion });
    const list = Array.from(strip.props.children).filter(Boolean);
    list.strip = strip;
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
  assert.equal(scene.type, 'View');
  assert.equal(scene.props.children.type, 'Activity');
  assert.equal(scene.props.children.props.mode, 'hidden');
  assert.equal(scene.props.pointerEvents, 'none');
  assert.equal(scene.props.importantForAccessibility, 'no-hide-descendants');
  assert.deepEqual(render('mibo').map(node => [node.key, node.type(node.props).props.children.props.mode]), [['mibo', 'visible'], ['project', 'hidden']]);
  assert.deepEqual(render(null).map(node => [node.key, node.type(node.props).props.children.props.mode]), [['mibo', 'hidden'], ['project', 'hidden']]);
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

test('the exact touch fraction positions two adjacent real pages edge-to-edge before release', () => {
  for (const width of [320, 393, 480]) {
    const { render, scenes } = mount();
    const position = { value: 0, interpolate({inputRange,outputRange}) {
      return { get current() {
        const t = (position.value-inputRange[0])/(inputRange[1]-inputRange[0]);
        return outputRange[0] + t*(outputRange[1]-outputRange[0]);
      }};
    }};
    const renderAt = (active, dragWidth) => {
      const list = render(active, scenes, {position, dragWidth});
      const strip = list.strip.props.style;
      const total = width - strip[1].right;
      const shift = strip[2].transform[0].translateX;
      return list.map(n => {
        const page = n.type(n.props).props;
        const { left, right } = page.style[2];
        assert.equal(total - left - right, width);
        return { name: n.key, mode: page.children.props.mode, events: page.pointerEvents,
          get x() { return left + shift.current; } };
      });
    };
    renderAt('mibo', 0);
    const pages = renderAt('project', width);
    assert.equal(pages.length,3);
    for (const page of pages) {
      assert.equal(page.mode,'visible');
      assert.equal(page.events,'none');
    }
    for (const value of [0.25,0.5,0.75,1,1.75,1.5,1.25,0.1]) {
      position.value = value;
      const left = Math.floor(value);
      assert.ok(Math.abs(pages[left].x + width*(value-left)) < 1e-6);
      assert.ok(Math.abs(pages[left+1].x - pages[left].x - width) < 1e-6);
    }
    position.value = 2;
    renderAt('cloud-assets', width);
    for (const name of ['cloud-assets','mibo','project','cloud-assets','project','mibo']) {
      const idle = renderAt(name, 0);
      const visible = idle.filter(p => p.mode === 'visible');
      assert.equal(visible.length, 1);
      assert.equal(visible[0].name, name);
      assert.equal(visible[0].events, 'box-none');
      // Clicking makes the new screen visible before the thumb finishes travelling.
      for (const value of [2,1.4,0.25,0]) {
        position.value = value;
        assert.equal(visible[0].x, 0);
      }
    }
  }
});
