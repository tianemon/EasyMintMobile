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
  const opened = [], requests = [], effects = [], states = [];
  let cursor = 0;
  const deps = {
    react: {
      useState: initial => { const id = cursor++; if (id >= states.length) states.push(initial);
        return [states[id], value => { states[id] = value; }]; },
      useRef: current => { const id = cursor++; return states[id] ??= { current }; },
      useEffect: callback => effects.push(callback),
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { StyleSheet: { create: x => x }, Platform: { OS: os },
      Keyboard: { dismiss() {} }, Linking: { openURL: async url => { opened.push(url); } } },
    'expo-application': { nativeApplicationVersion: '0.3.0', nativeBuildVersion: '5' },
    'expo-device': { supportedCpuArchitectures: [arch] },
    'expo-secure-store': { setItemAsync: async () => {} },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24, bottom: 0 }) },
    '../components/PickerSurface': { PickerBlurTarget: { Provider: 'provider' } },
    '../components/Header': { HEADER_HEIGHT: 44, FloatingHeader: 'header' },
    '../theme/theme-context': { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) },
    '../theme/tokens': { space: { s4: 16 } },
    './android-release': release,
  };
  deps['../updates/use-android-update'] = load('updates/use-android-update.ts', deps, {
    AbortController, setTimeout, clearTimeout,
    fetch: (url, init) => new Promise(resolve => requests.push({ url, signal: init.signal,
      reply: data => resolve({ ok: true, url, json: async () => data }) })),
  });
  const { SettingsScreen } = load('screens/SettingsScreen.tsx', deps);
  const render = (section = 'general') => {
    cursor = 0;
    const body = SettingsScreen({ section, onSectionChange: value => opened.push(value) }).props.children;
    const tree = body.type(body.props);
    function* walk(node) {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) { for (const child of node) yield* walk(child); return; }
      if (typeof node.type === 'function') { yield* walk(node.type(node.props)); return; }
      yield node;
      yield* walk(node.props?.children);
    }
    const nodes = [...walk(tree)];
    return { text: nodes.map(n => n.props?.children).filter(v => typeof v === 'string'),
      update: nodes.find(n => n.props?.accessibilityState?.busy !== undefined)?.props,
      tabs: nodes.find(n => n.type === 'header').props.title.props.children };
  };
  return { render, requests, opened, effects };
}

const name = 'EasyMint-v0.4.0.apk';
const url = 'https://github.com/tianemon/EasyMintMobile/releases/download/v0.4.0/' + name;
const data = { tag_name: 'v0.4.0', draft: false, prerelease: false,
  assets: [{ name, state: 'uploaded', size: 123, browser_download_url: url }] };
const flush = () => new Promise(resolve => setImmediate(resolve));

test('settings → Android check: one request, current, retry and explicit download only', async () => {
  const { render, requests, opened } = mount();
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
  assert.deepEqual(opened, [url]);
  page.tabs[1].props.onPress();
  assert.deepEqual(opened, [url, 'mibo']);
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
