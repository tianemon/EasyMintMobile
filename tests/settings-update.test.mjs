import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as release from '../src/updates/android-release.ts';

// Use the settings entry, update hook and parser together; mock native modules and GitHub.
const jsx = (type, props) => ({ type, props });
const compiled = new Map();
function load(file, deps, globals = {}) {
  if (!compiled.has(file)) compiled.set(file, ts.transpileModule(
    readFileSync(new URL('../src/' + file, import.meta.url), 'utf8'), {
      compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText);
  const exports = {};
  vm.runInNewContext(compiled.get(file), { exports, require: name => deps[name] ?? {}, ...globals });
  return exports;
}

function mount(os = 'android', arch = 'arm64-v8a') {
  const opened = [], requests = [], effects = [], states = [], slides = [];
  let layoutEffect, layoutCleanup;
  let cursor = 0;
  const deps = {
    react: {
      useState: initial => { const id = cursor++; if (id >= states.length) states.push(initial);
        return [states[id], value => { states[id] = typeof value === 'function' ? value(states[id]) : value; }]; },
      useRef: current => { const id = cursor++; return states[id] ??= { current }; },
      useEffect: callback => effects.push(callback),
      useLayoutEffect: callback => { layoutEffect = callback; },
      useMemo: callback => callback(),
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { PanResponder:{create: panHandlers => ({panHandlers})}, StyleSheet: { create: x => x }, Platform: { OS: os },
      Animated: { View: 'animated', Value: class {
        constructor(value) { this.value = value; }
        setValue(value) { this.value = value; }
        stopAnimation(callback) { callback?.(this.value); }
        interpolate(config) { return { value: this, ...config }; }
      }, timing: (value, config) => {
        let callback;
        const slide = { value, config, start: fn => { callback = fn; },
          stop: () => callback?.({ finished: false }),
          finish: () => { value.value = config.toValue; callback?.({ finished: true }); } };
        slides.push(slide);
        return slide;
      } }, Easing: { out: fn => fn },
      AccessibilityInfo: { addEventListener: () => ({ remove() {} }), isReduceMotionEnabled: async () => false },
      Keyboard: { dismiss() {} }, Linking: { openURL: async url => { opened.push(url); } } },
    'expo-application': { nativeApplicationVersion: '0.3.0', nativeBuildVersion: '5' },
    'expo-device': { supportedCpuArchitectures: [arch] },
    'expo-secure-store': { setItemAsync: async () => {} },
    '../theme/SettingsThemePaint': { useChromeColor: () => undefined },
    '../components/NeutralSwitch': { NeutralSwitch: 'switch' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24, bottom: 0 }) },
    '../components/PickerSurface': { PickerBlurTarget: { Provider: 'provider' } },
    '../components/Header': { HEADER_HEIGHT: 44, FloatingHeader: 'header' },
    '../components/LensBackdrop': { hasNativeLens: os === 'android' },
    '../theme/theme-context': { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) },
    '../theme/tokens': { space: { s4: 16 } },
    './android-release': release,
  };
  const downloadState = { autoDownload: false, download: null, loaded: true, busy: false };
  const starts = [];
  const downloader = {
    supported: true, getSnapshot: () => downloadState, refresh: async () => {},
    start: async (update, automatic = false) => { starts.push({ update, automatic }); },
    setAutoDownload: async enabled => { downloadState.autoDownload = enabled; },
  };
  deps['./android-download'] = deps['../updates/android-download'] = {
    androidDownloader: downloader, useAndroidDownload: () => downloadState,
  };
  deps['../updates/use-android-update'] = load('updates/use-android-update.ts', deps, {
    AbortController, setTimeout, clearTimeout,
    fetch: (url, init) => new Promise(resolve => requests.push({ url, signal: init.signal,
      reply: data => resolve({ ok: true, url, json: async () => data }) })),
  });
  deps['../components/TabPan'] = load('components/TabPan.ts', deps);
  const { SettingsScreen } = load('screens/SettingsScreen.tsx', deps);
  const render = (section = 'general', commit = false) => {
    cursor = 0;
    const body = SettingsScreen({ section, connectionsContent: jsx('slot', { children: 'connection editor' }), onSectionChange: value => opened.push(value) }).props.children;
    const tree = body.type(body.props);
    function* walk(node) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const child of node) yield* walk(child); return; }
      if (typeof node.type === 'function') { yield* walk(node.type(node.props)); return; }
      yield node;
      yield* walk(node.props?.children);
    }
    const nodes = [...walk(tree)];
    nodes.push(...walk(nodes.find(n => n.type === 'header').props.title));
    if (commit) { layoutCleanup?.(); layoutCleanup = layoutEffect?.(); }
    return { text: nodes.map(n => n.props?.children).filter(v => typeof v === 'string'),
      update: nodes.find(n => n.props?.accessibilityState?.busy !== undefined)?.props,
      tabs: nodes.filter(n => n.props?.accessibilityRole === 'tab'), nodes };
  };
  return { render, requests, opened, effects, slides, starts };
}

const name = 'EasyMint-v0.4.0.apk';
const url = 'https://github.com/tianemon/EasyMintMobile/releases/download/v0.4.0/' + name;
const data = { tag_name: 'v0.4.0', draft: false, prerelease: false,
  assets: [{ name, state: 'uploaded', size: 123, digest: 'sha256:' + 'a'.repeat(64), browser_download_url: url }] };
const flush = () => new Promise(resolve => setImmediate(resolve));

test('settings → Android check: one request, current, retry and explicit download only', async () => {
  const { render, requests, opened, starts } = mount();
  const page = render();
  for (const value of ['外观', '设备与连接', '配对电脑', '语音输入', '关于 EasyMint', '0.3.0 (5)', '检查更新'])
    assert.ok(page.text.includes(value), value);
  page.update.onPress();
  page.update.onPress();
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, release.latestReleaseApi);
  assert.equal(render().update.disabled, true);
  requests[0].reply({ ...data, tag_name: 'v0.3.0' });
  await flush();
  assert.ok(render().text.includes('已是最新版本'));
  render().update.onPress();
  requests[1].reply({ ...data, assets: [] });
  await flush();
  assert.ok(render().text.includes('检查失败，点按重试'));
  render().update.onPress();
  requests[2].reply(data);
  await flush();
  assert.deepEqual(opened, []);
  assert.ok(render().text.includes('发现新版本 0.4.0'));
  render().update.onPress();
  assert.deepEqual(starts.map(s => [s.update.url,s.automatic]), [[url,false]]);
  assert.deepEqual(opened, []);
  page.tabs[1].props.onPress();
  assert.deepEqual(opened, ['mibo']);
});

test('no APK check on iOS, no download on x86, cancel pending request when closing settings', () => {
  assert.equal(mount('ios').render().update, undefined);
  const intel = mount('android', 'x86_64');
  intel.render().update.onPress();
  assert.equal(intel.requests.length, 0);
  assert.ok(intel.render().text.includes('暂无适配此设备的安装包'));
  const phone = mount();
  const row = phone.render();
  const unmountUpdateRow = phone.effects.at(-1)();
  row.update.onPress();
  unmountUpdateRow();
  assert.equal(phone.requests[0].signal.aborted, true);
  phone.requests[0].reply(data);
});

test('connection editor is a separate tab and unmounts when leaving to discard secrets', () => {
  const { render, opened } = mount();
  const tabs = render().tabs;
  assert.equal(tabs[2].props.children.props.children, '连接');
  tabs[2].props.onPress();
  assert.deepEqual(opened, ['connections']);
  assert.ok(render('connections').text.includes('connection editor'));
  assert.ok(!render('mibo').text.includes('connection editor'));
});


test('measured settings tabs drive the highlight and viewport from the same native timeline', async () => {
  const { render, effects, slides } = mount();
  let page = render();
  const viewport = nodes => nodes.find(n => n.props?.testID === 'settings-section-viewport');
  viewport(page.nodes).props.onLayout({ nativeEvent: { layout: { width: 360 } } });
  [50, 54, 50].forEach((width, index) => page.tabs[index].props.onLayout({
    nativeEvent: { layout: { x: [2, 52, 106][index], width } },
  }));
  const unregister = effects[1]();
  await flush();
  page = render('connections', true);
  const pane = key => page.nodes.find(n => n.props?.testID === `settings-pane-${key}`);
  const screenMotion = pane('general').props.style[1].transform[0].translateX;
  const indicatorMotion = page.nodes.find(n => n.type === 'animated' && n.props.pointerEvents === 'none' && !n.props.testID)
    .props.style[1].transform[0].translateX;
  assert.equal(indicatorMotion.value, screenMotion.value);
  assert.deepEqual(Array.from(screenMotion.outputRange), [0, -360, -720]);
  assert.deepEqual(Array.from(pane('connections').props.style[1].transform[0].translateX.outputRange), [720, 360, 0]);
  assert.deepEqual(Array.from(pane('connections').props.style[1].opacity.inputRange), [1, 1.001, 2.999, 3]);
  assert.deepEqual(Array.from(pane('connections').props.style[1].opacity.outputRange), [0, 1, 1, 0]);
  assert.equal(pane('connections').props.style[1].opacity.value, screenMotion.value);
  assert.ok(viewport(page.nodes).props.children.includes(pane('connections')));
  assert.deepEqual(Array.from(indicatorMotion.outputRange), [3, 55, 107]);
  assert.equal(slides.at(-1).config.useNativeDriver, true);
  assert.equal(slides.at(-1).config.toValue, 2);
  slides.at(-1).finish();
  page = render('general', true);
  const connectionPane = pane('connections');
  assert.ok(connectionPane);
  assert.equal(connectionPane.props.pointerEvents, 'none');
  assert.equal(connectionPane.props.accessibilityElementsHidden, true);
  assert.equal(slides.at(-1).config.toValue, 0);
  render('mibo', true); // A second tap stops the outgoing transition without clearing a visible pane.
  assert.ok(render('mibo').text.includes('connection editor'));
  assert.equal(slides.at(-1).config.toValue, 1);
  slides.at(-1).finish();
  assert.ok(!render('mibo').text.includes('connection editor'));
  unregister();
});

test('settings honors reduced motion and does not animate a section change before layout', () => {
  const { render, slides } = mount();
  const page = render('connections', true);
  const viewport = page.nodes.find(n => n.props?.testID === 'settings-section-viewport');
  viewport.props.onLayout({ nativeEvent: { layout: { width: 360 } } });
  render('general', true);
  assert.equal(slides.length, 0);
  assert.ok(!render('general').text.includes('connection editor'));
});


test('dragging the settings selector moves the page timeline without changing sections until release', () => {
  const { render, opened } = mount();
  let page = render();
  const viewport = nodes => nodes.find(n => n.props?.testID === 'settings-section-viewport');
  viewport(page.nodes).props.onLayout({ nativeEvent: { layout: { width: 360 } } });
  [50, 54, 50].forEach((width, index) => page.tabs[index].props.onLayout({
    nativeEvent: { layout: { x: [2, 52, 106][index], width } },
  }));
  page = render();
  const tabs = page.nodes.find(n => n.props?.accessibilityRole === 'tablist').props;
  const motion = page.nodes.find(n => n.props?.testID === 'settings-pane-general')
    .props.style[1].transform[0].translateX.value;
  tabs.onPanResponderGrant();
  tabs.onPanResponderMove(null, { dx: 26 });
  assert.equal(motion.value, 0.5);
  assert.ok(render().text.includes('connection editor'));
  assert.deepEqual(opened, []);
  tabs.onPanResponderMove(null, { dx: 1000 });
  assert.equal(motion.value, 2);
  tabs.onPanResponderRelease(null, { dx: 1000 });
  assert.deepEqual(opened, ['connections']);
});


test('Settings freezes just its Android header until the latest tap, swipe or cancel settles', async () => {
  const { render, effects, slides } = mount();
  const initial = render();
  initial.nodes.find(n => n.props?.testID === 'settings-section-viewport').props.onLayout({
    nativeEvent: { layout: { width: 360 } },
  });
  [50, 54, 50].forEach((width, index) => initial.tabs[index].props.onLayout({
    nativeEvent: { layout: { x: [2, 52, 106][index], width } },
  }));
  effects[1](); // Resolve system Reduce Motion=false.
  await flush();
  const frozen = section => render(section).nodes.find(n => n.type === 'header').props.freezeBackdrop;
  assert.equal(frozen('general'), false);

  render('general').tabs[1].props.onPress();
  assert.equal(frozen('general'), true); // Before we commit the new screen.
  render('mibo', true);
  const first = slides.at(-1);
  render('mibo').tabs[0].props.onPress();
  render('general', true);
  first.finish(); // Late success belongs to the old motion.
  assert.equal(frozen('general'), true);
  slides.at(-1).finish();
  assert.equal(frozen('general'), false);

  const gesture = render('general').nodes.find(n => n.props?.accessibilityRole === 'tablist').props;
  gesture.onPanResponderGrant();
  assert.equal(frozen('general'), true);
  gesture.onPanResponderMove(null, { dx: 16 });
  gesture.onPanResponderTerminate();
  assert.equal(frozen('general'), true);
  slides.at(-1).finish();
  assert.equal(frozen('general'), false);
  assert.equal(mount('ios').render('mibo').nodes.find(n => n.type === 'header').props.freezeBackdrop, false);
});

test('Wi-Fi automatic downloading is off by default and enabling uses the Wi-Fi-only path', async () => {
  const { render, requests, starts } = mount();
  const getSwitch = () => render().nodes.find(n => n.props?.accessibilityLabel === '仅在 Wi-Fi 下自动下载更新').props;
  assert.equal(getSwitch().value, false);
  getSwitch().onValueChange(true);
  await flush();
  assert.equal(getSwitch().value, true);
  requests[0].reply(data);
  await flush();
  assert.equal(starts.length,1);
  assert.equal(starts[0].automatic,true);
  assert.equal(starts[0].update.url,url);
});
