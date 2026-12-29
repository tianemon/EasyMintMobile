import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props) => ({type, ...props});
const descendants = node => Array.isArray(node) ? node.flatMap(descendants)
  : node && typeof node === 'object' ? [node, ...descendants(node.children)] : [];
function load(file, modules) {
  const main = { exports: {} };
  const src = readFileSync(new URL('../src/components/' + file + '.tsx', import.meta.url), 'utf8');
  const { outputText } = ts.transpileModule(src, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS,
  }});
  vm.runInNewContext(outputText, {
    exports: main.exports,
    require: k => modules[k] ?? (k === 'react/jsx-runtime' ? { jsx, jsxs: jsx } : {}),
  });
  return main.exports;
}

test('top and bottom fades mirror each other independently of button height and title', () => {
  const { NavigationBarBackdrop } = load('NavigationBarBackdrop', {
    'react': { useId: () => 'edge' },
    'react-native': { StyleSheet: { create: x => x }, View: 'view', Animated: { View: 'solid' } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 27, bottom: 18 }) },
    '../theme/layout': { screenEdgeFade: bottom => bottom === 18 ? 48 : 0 },
    './ContentEdgeMask': { hasNativeContentEdge: true, ContentEdgeMask: 'mask' },
    '../theme/SettingsThemePaint': { useChromeColor: () => null },
    '../theme/theme-context': { useTheme: () => ({colors:{}}) },
  });
  const { Header, FloatingHeader } = load('Header', {
    'react-native': { StyleSheet: { create: x => x }, View: 'view', Animated: { View: 'solid' } },
    './Typography': { Text: 'text' },
    './NavigationBarBackdrop': { NavigationBarBackdrop: 'glass' },
    '../theme/tokens': { chatInset: 12, fontSize: { base: 14 }, miboNeutral: { light: {} } },
    '../theme/theme-context': { useTheme: () => ({colors:{}}), useThemedStyles: fn => fn({}) },
  });
  const pet = jsx('pet', {});
  for (const height of [undefined, 68]) {
    const row = FloatingHeader({ topInset: 27, contentHeight: height, title: pet });
    const [glass, header] = row.children;
    const top = NavigationBarBackdrop(glass);
    const bottom = NavigationBarBackdrop({bottom:true});
    assert.equal(top.style.at(-1).height, 48);
    assert.equal(bottom.style.at(-1).height, 48);
    assert.equal(top.children.fadeWidth, 47);
    assert.equal(top.children.fadeWidth, bottom.children.fadeWidth);
    assert.equal(top.children.topInset, bottom.children.bottomInset);
    assert.equal(top.children.bottomInset, bottom.children.topInset);
    const rendered = Header(header);
    assert.equal(rendered.style.at(-1).height, height ?? 44);
    assert.equal(descendants(rendered).filter(n => n.type === 'pet').length, 1);
  }
});

function renderPreview({ reduce=false, ready=true, failed=false, working=false, wave=false }={}) {
  let i=0;
  const values=[true, reduce, wave, ready, failed];
  const writes=[];
  const { MiBoPreview, MiBoActor } = load('MiBoActor', {
    'react': { useEffect: () => {}, useRef: value => ({current:value}), useState: () => { const key=i++; return [values[key], v=>writes.push([key,v])]; } },
    'react-native': { AppState: {currentState:'active'}, Platform:{OS:'android'}, Image:'image',
      Pressable:'button', View:'view', StyleSheet:{create:x=>x, absoluteFill:{}} },
    'expo-modules-core': {requireOptionalNativeModule:()=>true, requireNativeViewManager:()=>'native'},
    './MiBoAvatar': {MiBoAvatar:'portrait'},
  });
  const appear=()=>{};
  const result=MiBoPreview({working, compact:true, onOpenAppearance:appear});
  return {result, children:descendants(result), MiBoActor, appear, writes};
}

test('compact preview reuses the idle and busy cues; tap waves and long press opens existing settings', () => {
  const idle=renderPreview(), busy=renderPreview({working:true}), wave=renderPreview({working:true,wave:true});
  assert.equal(idle.result.onLongPress,idle.appear);
  idle.result.onPress();
  assert.equal(idle.writes[0][1],true);
  assert.equal(idle.children.find(n=>n.type===idle.MiBoActor).cue,'idle');
  assert.equal(busy.children.find(n=>n.type===busy.MiBoActor).cue,'working');
  assert.equal(wave.children.find(n=>n.type===wave.MiBoActor).cue,'wave');
});

test('compact preview respects reduced motion and keeps full-body fallback without the native scene', () => {
  const still=renderPreview({reduce:true}), fallback=renderPreview({failed:true});
  assert.equal(still.children.find(n=>n.type===still.MiBoActor).cue,'still');
  still.result.onPress();
  assert.equal(still.writes.length,0);
  assert.equal(fallback.children.some(n=>n.type===fallback.MiBoActor),false);
  assert.equal(fallback.children.some(n=>n.type==='image' && n.resizeMode==='contain'),true);
});

test('header groups only visible controls, without an empty pill beside a single action', () => {
  const { Header } = load('Header', {
    'react-native': { StyleSheet: { create: x => x }, View: 'view', Animated: { View: 'solid' } },
    './Typography': { Text:'text' },
    '../theme/tokens': { chatInset:16, fontSize:{base:14}, miboNeutral:{light:{}} },
    '../theme/theme-context': { useTheme:()=>({colors:{}}), useThemedStyles:fn=>fn({}) },
    '../theme/SettingsThemePaint': {useChromeColor:()=>undefined},
  });
  const groupSizes = props => descendants(Header(props)).filter(n=>n.type?.name==='ActionSurface').map(n=>{
    const surface=n.type(n);
    assert.equal(surface.pointerEvents,'none');
    if (props.solidSettings && n.end) {
      assert.equal(surface.children.type, 'solid');
      assert.equal(surface.children.blurTarget, undefined);
    } else if (props.blurTarget) {
      assert.equal(surface.children.variant,'liquid');
      assert.equal(surface.children.blurTarget, props.blurTarget);
      assert.equal(surface.children.intensity,8);
      assert.equal(surface.children.composerOptics,true);
      assert.equal(surface.children.sheen,false);
      assert.equal(surface.children.animatedFill,undefined);
    }
    return surface.style[1].width;
  });
  assert.deepEqual(groupSizes({blurTarget:{current:{}},left:jsx('actions',{}),leftSlots:2,right:jsx('call',{}),onOpenSettings:()=>{}}),[84,84]);
  assert.deepEqual(groupSizes({blurTarget:{current:{}},solidSettings:true,onBack:()=>{},onOpenSettings:()=>{}}),[38,38]);
  assert.deepEqual(groupSizes({blurTarget:{current:{}},onBack:()=>{},onOpenSettings:()=>{}}),[38,38]);
  assert.deepEqual(groupSizes({blurTarget:{current:{}},onBack:()=>{},onOpenSettings:()=>{},chatTint:true}),[38,38]);
  assert.deepEqual(groupSizes({onBack:()=>{},onOpenSettings:()=>{}}),[38,38]);
  assert.deepEqual(groupSizes({title:'功能',right:jsx('manage',{})}),[38]);
  assert.deepEqual(groupSizes({title:'设置'}),[]);
});
