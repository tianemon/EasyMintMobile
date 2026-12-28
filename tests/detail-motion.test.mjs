import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

// Keep time under test control: a second tap can arrive between layout and completion.
function mount(name, props, reduced = false) {
  const file = name === 'SettingsDisclosure' ? name : 'MiBoMessageActions';
  const source = readFileSync(new URL('../src/components/' + file + '.tsx', import.meta.url), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText;
  const jsx = (type, props) => ({ type, ...props });
  const slots = [], animations = [], effects = [], exports = {};
  let cursor;
  const deps = {
    react: {
      useState(value) {
        const i = cursor++;
        if (!(i in slots)) slots[i] = value;
        return [slots[i], next => { slots[i] = typeof next === 'function' ? next(slots[i]) : next; }];
      },
      useRef: current => slots[cursor++] ??= { current },
      useMemo: make => make(),
      useLayoutEffect(fn, keys) {
        const i = cursor++;
        if (slots[i]?.keys.every((key, j) => key === keys[j])) return;
        effects.push(() => { slots[i]?.dispose?.(); slots[i] = { keys, dispose: fn() }; });
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'fragment' },
    'react-native': {
      View: 'view', Pressable: 'press', StyleSheet: { create: x => x }, Keyboard: { dismiss() {} },
      useAnimatedValue: value => slots[cursor++] ??= {
        value, setValue(x) { this.value = x; }, interpolate(config) { return { source: this, ...config }; },
      },
      Animated: {
        View: 'animated', multiply: (a,b) => () => a.value * b.value,
        timing: (value, config) => ({
          start(cb) { this.end = cb; animations.push(this); },
          stop() { this.stopped = true; this.end?.({ finished: false }); },
          finish() { value.setValue(config.toValue); this.end?.({ finished: true }); },
          value, config,
        }),
      },
      Easing: { out: x => x },
    },
    '../theme/theme-context': { useTheme: () => ({ colors: {} }), useThemedStyles: make => make({}) },
    '../theme/tokens': { space: { s4: 16 }, radius: {}, fontSize: {} },
    '../mibo/reaction-emoji-data': { reactionEmojiData: { faces: [['🙂','smile']] } },
    './useReduceMotion': { useReduceMotion: () => reduced },
  };
  vm.runInNewContext(code, { require: key => deps[key] ?? {}, exports });
  function render() {
    cursor = 0;
    const tree = exports[name](props);
    effects.splice(0).forEach(run => run());
    return tree;
  }
  return { render, animations, reduce: () => { reduced = true; render(); } };
}

const layout = (height, width = 300) => ({ nativeEvent: { layout: { width, height } } });

test('disclosure measures once before animation, reverses in place and keeps draft mounted', () => {
  const draft = {};
  const { render, animations } = mount('SettingsDisclosure', { label: '连接', children: draft });
  const row = () => render().children[0], body = () => render().children[1];
  assert.equal(body(), false);
  row().onPress();
  assert.equal(body().style.height(), 0);
  assert.equal(animations.length, 0);
  body().children.onLayout(layout(200));
  assert.equal(row().accessibilityState.expanded, true);
  animations[0].value.setValue(0.4);
  assert.equal(body().style.height(), 80);
  row().onPress();
  assert.equal(body().style.height(), 80);
  assert.ok(animations[0].stopped);
  assert.equal(animations[1].config.toValue, 0);
  assert.equal(body().pointerEvents, 'none');
  assert.ok(body().accessibilityElementsHidden);
  animations[1].finish();
  assert.equal(body().style.display, 'none');
  assert.equal(body().children.children, draft);
  row().onPress();
  body().children.onLayout(layout(240));
  animations[2].finish();
  assert.equal(body().style, undefined);
  assert.equal(body().children.children, draft);
});

test('default-open settings show immediately; reducing motion settles an in-flight collapse', () => {
  const { render, animations, reduce } = mount('SettingsDisclosure', { label: 'QQ', defaultOpen: true });
  render().children[1].children.onLayout(layout(310));
  assert.equal(animations.length, 0);
  render().children[0].onPress();
  render();
  reduce();
  assert.equal(render().children[1].style.display, 'none');
  assert.ok(animations[0].stopped);
  render().children[0].onPress();
  render();
  assert.equal(render().children[1].style, undefined);
  assert.equal(animations.length, 1);
});

test('settings switch reveals the rule list; collapsing its title does not disable the switch', () => {
  const changes = [];
  const toggle = { value: false, disabled: false, onValueChange: value => { toggle.value = value; changes.push(value); } };
  const { render, animations } = mount('SettingsDisclosure', { label: '转发到主会话', adjacentChevron: true, toggle });
  const title = () => render().children[0].children[0], control = () => render().children[0].children[1];
  assert.equal(title().accessibilityState.expanded, false);
  assert.equal(control().accessibilityLabel, '转发到主会话');
  control().onValueChange(true);
  render().children[1].children.onLayout(layout(120));
  assert.equal(title().accessibilityState.expanded, true);
  animations[0].finish();
  title().onPress();
  assert.equal(title().accessibilityState.expanded, false);
  assert.equal(control().value, true);
  assert.deepEqual(changes, [true]);
  control().onValueChange(false);
  assert.equal(control().value, false);
  assert.deepEqual(changes, [true, false]);
});

test('message menu waits for actual dimensions, copies immediately and stays within margins', () => {
  const calls = [];
  const { render, animations } = mount('UserMessageMenu', {
    point: { x: 12, y: 25 }, safeTop: 16, safeBottom: 16,
    onClose: () => calls.push('close'), onCopy: () => calls.push('copy'),
  });
  render().onLayout(layout(600));
  const panel = () => render().children[1];
  assert.equal(panel().style[1].opacity.value, 0);
  assert.equal(animations.length, 0);
  panel().onLayout(layout(50, 96));
  assert.equal(panel().style[1].left, 16);
  assert.equal(panel().style[1].top, 35);
  assert.equal(animations.length, 1);
  panel().children.children[1].onPress();
  assert.deepEqual(calls, ['close','copy']);
});

test('reaction picker animates page switches but not typing, and respects reduced motion', () => {
  for (const reduced of [false, true]) {
    const { render, animations } = mount('ReactionPicker', {}, reduced);
    const content = () => render().children[1].children.children[0].children;
    content().children[1].onPress();
    content()[0].children[1].onChangeText('笑');
    content()[0].children[0].onPress();
    render();
    assert.equal(animations.length, reduced ? 0 : 3);
  }
});

test('editor disclosure supports collapsing from Cancel and reopening from the title', () => {
  const {render}=mount('SettingsDisclosure',{label:'MiBo 记忆',children:collapse=>({cancel:collapse})},true);
  const title=()=>render().children[0], body=()=>render().children[1];
  title().onPress();
  assert.equal(title().accessibilityState.expanded,true);
  body().children.children.cancel();
  assert.equal(title().accessibilityState.expanded,false);
  title().onPress();
  assert.equal(title().accessibilityState.expanded,true);
  title().onPress();
  assert.equal(body().pointerEvents,'none');
});
