import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import * as layout from '../src/theme/layout.ts';
import ts from 'typescript';

const code = (path) => ts.transpileModule(readFileSync(new URL('../src/' + path, import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const settingsCode = code('components/useAppMotion.ts');
const miboCode = code('screens/useMiBoPanel.ts');
const panelCode = code('components/panelMotion.ts');

// Drive the actual hooks with controllable native completions and network waits.
function mount(hook, os = 'ios') {
  const slots = [], runs = [], exports = {}, timers = new Set();
  let index, reduced = false;
  class Value {
    constructor(value) { this.value = value; }
    setValue(value) { this.value = value; }
    interpolate(config) {
      const source = this;
      return { ...config, get value() { return source.value; } };
    }
  }
  const modules = {
    react: {
      useMemo: fn => fn(), useCallback: fn => fn,
      useRef: current => slots[index++] ??= { current },
      useState(initial) {
        const state = slots[index] ?? { value: typeof initial === 'function' ? initial() : initial };
        slots[index++] = state;
        return [state.value, next => { state.value = next; }];
      },
      useLayoutEffect(fn, deps) {
        const slot = index++;
        if (slots[slot]?.deps.every((value, i) => deps[i] === value)) return;
        slots[slot]?.cleanup?.();
        slots[slot] = { deps, cleanup: fn() };
      },
    },
    '../theme/layout': layout,
    'react-native': {
      Platform: { OS: os }, Keyboard: { dismiss() {} },
      Easing: { cubic: 'cubic', quad: 'quad', out: x => 'out-' + x, in: x => 'in-' + x },
      useAnimatedValue: value => slots[index++] ??= new Value(value),
      Animated: { Value, add: (page, tab) => ({ page, tab }), timing: (value, options) => ({
        value,
        options, from: value.value,
        start(fn) { this.notify = fn; runs.push(this); },
        stop() { this.stopped = true; this.notify?.({ finished: false }); },
        finish() { value.setValue(options.toValue); this.notify?.({ finished: true }); },
      }) },
    },
    './useReduceMotion': { useReduceMotion: () => reduced },
  };
  const reduceMotion = { useReduceMotion: () => reduced };
  const shared = {};
  vm.runInNewContext(panelCode, { exports: shared, require: key => modules[key] });
  Object.assign(modules, { './panelMotion': shared, '../components/panelMotion': shared, '../components/useReduceMotion': reduceMotion });
  vm.runInNewContext(hook === 'useMiBoPanel' ? miboCode : settingsCode, { exports, require: key => modules[key],
    setTimeout: fn => { timers.add(fn); return fn; }, clearTimeout: fn => timers.delete(fn) });
  return {
    render(...args) { index = 0; return exports[hook](...args); },
    runs, timers, reduce() { reduced = true; },
  };
}

test('one motion per visible page change; project depth and the three tabs reverse correctly', () => {
  const { render, runs, reduce } = mount('useAppMotion');
  render('home', 'mibo');
  render('projects', 'mibo');
  assert.equal(runs.length, 0);
  for (const page of ['home', 'projects', 'sessions', 'chat']) render(page, 'project');
  render('chat', 'cloud-assets');
  render('chat', 'project');
  render('sessions', 'project');
  render('home', 'project');
  render('home', 'mibo');
  assert.deepEqual(runs.map(run => run.from), [1, 1, 1, 1, 1, -1, -1, -1, -1]);
  assert.ok(runs.every(({ options }) => options.useNativeDriver && !options.isInteraction));
  assert.ok(runs.slice(0, -1).every(run => run.stopped));
  reduce();
  assert.equal(render('home', 'project').style.opacity.value, 0);
  assert.ok(runs.at(-1).stopped);
  assert.equal(runs.length, 9);
});

test('short list requests skip the loader, long waits retain direction, pairing is immediate', () => {
  const { render, runs, timers } = mount('useAppMotion');
  const show = (page, busy = false, pairing = false) => render(page, 'project', pairing, busy);
  show('sessions');
  assert.equal(show('sessions', true).loading, false);
  assert.equal(timers.size, 1);
  show('chat');
  assert.equal(timers.size, 0);
  assert.equal(show('sessions', true).loading, false);
  assert.equal(runs.at(-1).from, -1);
  show('sessions');
  show('sessions', true);
  for (const timer of timers) timer();
  assert.equal(show('sessions', true).loading, true);
  show('projects');
  assert.equal(runs.at(-1).from, -1);
  show('scanner');
  assert.equal(show('projects', true).loading, true);
  assert.equal(show('projects', false, true).loading, false);
  show('home');
  assert.equal(runs.at(-1).from, -1);
});

test('settings expands from the upper right and reverses in place on close', () => {
  const { render, runs, reduce } = mount('useSettingsMotion');
  let dismissed = 0;
  const close = () => dismissed++;
  render(false, close);
  const overlay = render(true, close);
  assert.equal(overlay.style.transformOrigin, 'right top');
  assert.equal(runs[0].options.toValue, 1);
  assert.equal(runs[0].options.useNativeDriver, true);
  render(true, close);
  assert.equal(runs.length, 1);
  runs[0].value.setValue(0.4);
  overlay.close();
  assert.ok(render(true, close).closing);
  assert.equal(runs[1].from, 0.4);
  assert.equal(runs[1].options.toValue, 0);
  assert.equal(runs[1].options.useNativeDriver, true);
  assert.ok(runs[0].stopped);
  assert.equal(dismissed, 0);
  runs[1].finish();
  assert.equal(dismissed, 1);
  render(false, close);
  render(true, close).close();
  render(true, close);
  reduce();
  render(true, close);
  assert.equal(dismissed, 2);
  assert.ok(runs.at(-1).stopped);
});


test('settings and task corners share fades, scale, easing and duration; only the anchor is mirrored', () => {
  const settings = mount('useSettingsMotion');
  const mibo = mount('useMiBoPanel');
  const right = settings.render(true, () => {});
  const left = mibo.render('tasks', 'corner');
  const config = ({ value, ...rest }) => JSON.parse(JSON.stringify(rest));
  assert.equal(right.style.transformOrigin, 'right top');
  assert.equal(left.panel.transformOrigin, 'left top');
  assert.deepEqual(config(right.style.opacity), config(left.panel.opacity));
  assert.deepEqual(config(right.underlay.opacity), config(left.underlay.opacity));
  assert.deepEqual(config(right.style.transform[1].translateY), config(left.panel.transform[1].translateY));
  assert.deepEqual(config(right.style.transform[2].scale), config(left.panel.transform[2].scale));
  assert.equal(right.style.transform[0].translateX.outputRange[0], -left.panel.transform[0].translateX.outputRange[0]);
  assert.equal(right.style.transform[0].translateX.outputRange[1], 0);
  assert.deepEqual(config(settings.runs[0].options), config(mibo.runs[0].options));
  right.close();
  settings.render(true, () => {});
  mibo.render(undefined, 'corner');
  assert.deepEqual(config(settings.runs[1].options), config(mibo.runs[1].options));
});

test('Android page motion keeps native translation without a full-scene alpha layer', () => {
  const { render, runs } = mount('useAppMotion', 'android');
  const start = render('home', 'mibo');
  start.tabPosition.setValue(0.6);
  const before = start.style.transform[0].translateX.tab;
  assert.equal(before.value, 0.6);
  assert.equal(before.inputRange[1], 0);
  assert.ok(before.outputRange[2] < 0);
  const { style, tabPosition } = render('home', 'project');
  assert.equal(start.tabPosition, tabPosition);
  assert.equal(style.opacity, 1);
  assert.equal(style.transform[0].translateX.tab.inputRange[1], 1);
  assert.equal(runs.length, 0, 'the shared tab spring must not start a second entrance animation');
  tabPosition.setValue(1);
  const detail = render('sessions', 'project');
  assert.equal(runs.at(-1).options.useNativeDriver, true);
  assert.equal(detail.style.transform[0].translateX.page.value, 1);
});
