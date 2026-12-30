import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as scroll from '../src/session/chat-scroll.ts';
import * as petThrow from '../src/mibo/pet-throw.ts';
import * as timeline from '../src/mibo/voice-cards.ts';

// Exercise the production hook and list with in-memory native events, not a real keyboard or timer.
function harness(source, os = 'android', metrics, native = false) {
  const js = ts.transpileModule(readFileSync(new URL('../src/' + source, import.meta.url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const hooks = [], events = new Map(), exports = {};
  let index;
  const jsx = (type, props) => ({ type, props });
  function slot(initial) {
    const i = index++;
    if (!(i in hooks)) hooks[i] = typeof initial === 'function' ? initial() : initial;
    return [hooks[i], value => { hooks[i] = value; }];
  }
  const modules = {
    react: {
      createElement: jsx, memo: fn => fn, useCallback: fn => fn, useMemo: fn => fn(), useState: slot,
      useRef: initial => slot({ current: initial })[0], useImperativeHandle() {},
      useLayoutEffect: fn => slot(fn), useEffect: fn => fn(),
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': {
      Platform: { OS: os, Version: 35 }, View: 'View', KeyboardAvoidingView: 'KAV', FlatList: 'FlatList',
      Keyboard: { metrics: () => metrics, addListener: (name, fn) => events.set(name, fn) },
    },
    'expo-modules-core': {
      requireOptionalNativeModule: () => native ? { supportsChatImeDock: true } : null,
      requireNativeViewManager: (module, view) => module + '.' + view,
    },
    '../theme/theme-context': { useThemedStyles: () => ({}), useTheme: () => ({ colors: {} }) },
    '../session/chat-scroll': scroll, '../mibo/voice-cards': timeline, '../mibo/pet-throw': petThrow,
  };
  vm.runInNewContext(js, { exports, require: name => modules[name] ?? {} });
  return { events, exports, render(fn, props) { index = 0; return fn(props); } };
}

const layout = height => ({ nativeEvent: { layout: { height, y: 0 } } });
test('Android keyboard, tab bar and multiline composer share one layout without double-counting resize', () => {
  const h = harness('hooks/useChatDock.ts');
  const render = () => h.render(h.exports.useChatDock, 49);
  assert.equal(h.exports.ChatViewport, 'View');
  const initial = render();
  initial.viewportProps.onLayout(layout(820));
  initial.floatingProps.ref({ getBoundingClientRect: () => ({ height: 64 }) });
  function check(ime, tab, card) {
    const dock = render();
    assert.deepEqual([dock.viewportProps.style.paddingBottom, dock.floaterBottom, dock.floatingHeight], [ime, tab, card]);
  }
  check(0, 49, 64);
  h.events.get('keyboardDidShow')({ endCoordinates: { screenY: 500, height: 320 } });
  check(320, 0, 64);
  initial.floatingProps.onLayout(layout(124));
  check(320, 0, 124);
  h.events.get('keyboardDidShow')({ endCoordinates: { screenY: 440, height: 380 } });
  check(380, 0, 124);
  initial.viewportProps.onLayout(layout(540));
  check(100, 0, 124);
  initial.viewportProps.onLayout(layout(440));
  check(0, 49, 124); // tabs move up with the window if Android resized the whole root
  h.events.get('keyboardDidHide')();
  initial.viewportProps.onLayout(layout(820));
  initial.floatingProps.onLayout(layout(64));
  check(0, 49, 64);
});

test('remount with visible keyboard, and iOS retains native padding animation', () => {
  const metrics = { screenY: 540, height: 300 };
  const android = harness('hooks/useChatDock.ts', 'android', metrics);
  assert.equal(android.render(android.exports.useChatDock, 49).viewportProps.style.paddingBottom, 300);
  const ios = harness('hooks/useChatDock.ts', 'ios');
  assert.equal(ios.exports.ChatViewport, 'KAV');
  assert.equal(ios.render(ios.exports.useChatDock, 49).viewportProps.behavior, 'padding');
  ios.events.get('keyboardWillShow')({ endCoordinates: metrics });
  assert.equal(ios.render(ios.exports.useChatDock, 49).floaterBottom, 0);
  ios.events.get('keyboardWillHide')();
  assert.equal(ios.render(ios.exports.useChatDock, 49).floaterBottom, 49);
});

test('late MiBo transcript keeps history anchored, never forces a jump; outgoing reply explicitly returns to bottom', () => {
  const h = harness('screens/MiBoChat.tsx');
  const props = { messages: [{ref:'old', timestamp: 100}], voiceCards: [], activity: {}, outgoing: [] };
  const render = () => h.render(h.exports.MiBoChat, props).props.children[0].props.children.props;
  const first = render(), jumps = [];
  first.ref.current = { scrollToOffset: ({offset}) => jumps.push(offset) };
  assert.equal(first.inverted, true);
  assert.equal(first.keyboardShouldPersistTaps, 'handled');
  assert.equal(first.maintainVisibleContentPosition, undefined);
  first.onScroll({nativeEvent: {contentOffset: {y: 320}}});
  assert.equal(render().maintainVisibleContentPosition.minIndexForVisible, 0);
  props.voiceCards = [{ id: 'late', started: 220, completed: true, complete: true }];
  const history = render();
  assert.equal(history.data[0].key, 'voice:late');
  assert.equal(history.maintainVisibleContentPosition.minIndexForVisible, 0);
  assert.deepEqual(jumps, []);
  props.messages = [{ref:'pending:new', timestamp:300}, ...props.messages];
  render().onScroll({nativeEvent: {contentOffset: {y: 0}}});
  assert.equal(render().maintainVisibleContentPosition, undefined);
  assert.deepEqual(jumps, [0]);
});


test('Android native dock does not also apply JS keyboard metrics or subscribe to endpoint events', () => {
  const h = harness('hooks/useChatDock.ts', 'android', { screenY: 500, height: 320 }, true);
  const dock = h.render(h.exports.useChatDock, 49);
  assert.equal(h.exports.ChatViewport, 'MintLens.ChatImeDock');
  assert.equal(dock.viewportProps.tabInset, 49);
  assert.equal(dock.viewportProps.style.paddingBottom, undefined);
  assert.equal(dock.floaterBottom, 49);
  assert.equal(h.events.size, 0);
  const transcript = h.exports.chatImePlane('transcript', 'chat-history');
  const floating = h.exports.chatImePlane('dock', 'composer-and-jump-button');
  assert.equal(transcript.props.testID, 'chat-ime-transcript');
  assert.equal(floating.props.testID, 'chat-ime-dock');
  assert.equal(floating.props.pointerEvents, 'box-none');
  assert.equal(transcript.props.collapsable, false);
  const ios = harness('hooks/useChatDock.ts', 'ios', undefined, true);
  assert.equal(ios.exports.chatImePlane('dock', 'same native keyboard avoidance'), 'same native keyboard avoidance');
});

test('Android keyboard dismissal releases only the focused chat editor without clearing the draft', () => {
  const h = harness('hooks/useComposerFocus.ts', 'android', undefined, true);
  const ref = h.render(h.exports.useComposerFocus);
  const hide = h.events.get('keyboardDidHide');
  hide(); // voice recording can unmount the editor
  let focused = false;
  let blurs = 0;
  ref.current = {
    value: '保留草稿',
    isFocused: () => focused,
    blur() { focused = false; blurs++; },
  };
  hide();
  assert.equal(blurs, 0);
  focused = true;
  hide();
  hide();
  assert.equal(blurs, 1);
  assert.equal(focused, false);
  assert.equal(ref.current.value, '保留草稿');
  const ios = harness('hooks/useComposerFocus.ts', 'ios');
  ios.render(ios.exports.useComposerFocus);
  assert.equal(ios.events.size, 0);
});
