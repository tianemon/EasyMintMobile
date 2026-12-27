import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import * as layout from '../src/theme/layout.ts';
const { bottomTabPositions, bottomTabIconSize, miboTabRightEdge, listBottomPadding, listFabGap, listFabSize, tabBarHeight } = layout;
const theme = {};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/theme/tokens.ts', import.meta.url), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop:true },
}).outputText, { exports: theme, require: () => JSON.parse(readFileSync(
  new URL('../modules/mint-lens/android/src/main/assets/em-liquid-app.json', import.meta.url), 'utf8',
)) });
const { bottomTabColors, lightColors, darkColors, radius, space } = theme;

test('list clearance follows the measured bar and leaves the last row clear of the FAB', () => {
  const largerNavHeight = tabBarHeight + 18;
  assert.equal(listBottomPadding(largerNavHeight, true) - listBottomPadding(tabBarHeight, true), 18);
  assert.ok(listBottomPadding(largerNavHeight, true) > largerNavHeight + listFabGap + listFabSize);
  assert.equal(listBottomPadding(largerNavHeight, false) - listBottomPadding(tabBarHeight, false), 18);
});

test('floating bar and dock keep the selected button centred while moving up', () => {
  assert.equal(tabBarHeight, layout.tabCapsuleHeight + layout.tabBottomGap);
  assert.equal(tabBarHeight + layout.composerGap - (49 + 20), 7);
  assert.equal(layout.tabBottomGap + layout.tabCapsuleHeight/2 - 49/2, 13.5);
  for (const width of [320,360,393,480]) {
    const {centers} = bottomTabPositions(width,16,8,miboTabRightEdge.maid);
    const inset = layout.tabCapsuleInsets(width,centers);
    assert.ok(inset.left > 0 && inset.right > 0);
    assert.ok(Math.abs(centers[0] - inset.left - 36) < .01);
    assert.ok(Math.abs(width - inset.right - centers[2] - 36) < .01);
  }
  assert.equal(listBottomPadding(tabBarHeight, true) - tabBarHeight, listFabSize + listFabGap + 4);
  assert.equal(listBottomPadding(tabBarHeight, false) - tabBarHeight, 20);
});

test('bottom icons close one third of the visible gaps while preserving centered project and touch targets', () => {
  for (const width of [320, 390, 480]) {
    for (const edge of Object.values(miboTabRightEdge)) {
      const { centers: [left, center, right], touchWidth } = bottomTabPositions(width, 16, 8, edge);
      const old = (width - 32 + 8) / 3;
      const project = bottomTabIconSize.project * 11 / 24;
      const mibo = bottomTabIconSize.mibo * (edge / 1024 - 0.5);
      const assets = bottomTabIconSize['cloud-assets'] * 10 / 24;
      assert.equal(center, width / 2);
      assert.ok(Math.abs((center - left - project - mibo) / (old - project - mibo) - 2 / 3) < 1e-10);
      assert.ok(Math.abs((right - center - project - assets) / (old - project - assets) - 2 / 3) < 1e-10);
      assert.ok(touchWidth >= 48 && touchWidth <= Math.min(center - left, right - center));
    }
  }
});

test('tab selection contrasts with each solid canvas and uses contrasting ink on glass', () => {
  for (const [mode, colors] of [['light',lightColors],['dark',darkColors]]) {
    const tab = bottomTabColors[mode];
    assert.equal(tab.selectedInk, mode === 'light' ? colors.black : '#ffffff');
    assert.notEqual(tab.selectedInk, colors.content);
    assert.equal(tab.idleInk, colors.textSecondary);
    assert.equal(tab.selectedFill, undefined);
  }
});

function mountBottomTabs({ defer = false, appearance = false } = {}) {
  const tabSource = readFileSync(new URL('../src/components/BottomTabs.tsx', import.meta.url), 'utf8');
  const exports = {};
  const jsx = (type, props) => ({ type, ...props });
  const hooks = [];
  const anims = [];
  const finishes = [];
  const changes = [];
  let effectiveMode = 'light';
  let cursor = 0, position;
  let motionChange;
  let requested;
  function memo(fn, deps) {
    const i = cursor++;
    if (!hooks[i] || !deps.every((v, j) => Object.is(v, hooks[i].deps[j]))) hooks[i] = { value: fn(), deps };
    return hooks[i].value;
  }
  const mocks = {
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment:'fragment' },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: 18 }) },
    'react-native': {
      Pressable:'pressable', Image:'image', View:'view', StyleSheet:{create: styles => styles},
      Animated:{
        View:'animated',
        Value:class {
          constructor(x) { this.x=x; }
          setValue(x) { this.x=x; this.listener?.({value:x}); }
          stopAnimation(cb) { cb?.(this.x); }
          addListener(listener) { this.listener=listener; return 'listener'; }
          removeListener() { this.listener=undefined; }
          interpolate(config) { return { value:this, ...config }; }
        },
        multiply:(jelly, lift) => ({ jelly, lift }),
        spring:(value, config) => ({ start(done) {
          if (value !== position) { value.setValue(config.toValue); done?.({finished:true}); return; }
          anims.push(config); value.setValue(config.toValue); if (defer) finishes.push(done); else done?.({finished:true}); } }),
      },
      Easing:{cubic:'cubic', out: x => x},
      PanResponder:{create: panHandlers => ({panHandlers})},
      AccessibilityInfo:{
        isReduceMotionEnabled: async () => false,
        addEventListener: (_, listener) => { motionChange = listener; return { remove() {} }; },
      },
    },
    './LensBackdrop': { LensBackdrop: 'lens' },
    '../theme/appearance-jelly': { JELLY_OVERHANG: 13 },
    './useLiquidThumb': { useLiquidThumb: () => ({reducedMotion:{current:false}, begin(){}, move(){}, end(){}, scaleX:'sx', scaleY:'sy'}) },
    './Typography': { Text:'text' }, './NavigationBarBackdrop': { NavigationBarBackdrop:'backdrop',NavigationCapsule:'capsule' },
    './icons': { CloudAssetsIcon:'cloud-assets-icon', ProjectTabIcon:'project-icon' },
    './MiBoTabIcon': { MiBoTabIcon:'mibo-icon', miboTabPortrait: style => style ?? 'maid' },
    'react': {
      useState: initial => {
        const slot = memo(() => ({ value:cursor === 1 ? 390 : initial }), []);
        return [slot.value, value => { slot.value=value; }];
      }, useMemo: memo,
      useRef: value => memo(() => ({ current:value }), []),
      useEffect: (fn, deps) => memo(fn,deps), useLayoutEffect: (fn, deps) => memo(fn,deps),
    },
    '../theme/layout': layout,
    '../theme/theme-context': { useThemedStyles: factory => factory(effectiveMode === 'light' ? lightColors : darkColors),
      useTheme: () => ({ effectiveMode }) },
    '../theme/tokens': { bottomTabColors, radius, space, fontSize:{xxs:10} },
  };
  const pressExports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/useLiquidPress.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 },
  }).outputText, { exports:pressExports, require:name => mocks[name] ?? {} });
  mocks['./useLiquidPress'] = pressExports;
  if (appearance) {
    let mode = 'light';
    mocks['../theme/SettingsThemePaint'] = { useSettingsColor: () => null, SettingsText:'text' };
    mocks['../theme/theme-context'].useTheme = () => ({effectiveMode, colors:effectiveMode === 'dark' ? darkColors : lightColors});
    mocks['../theme/theme-context'].useThemeMode = () => ({ mode, setMode: next => { mode=next; changes.push(next); } });
    vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/AppearanceSlider.tsx', import.meta.url), 'utf8'), {
      compilerOptions: { jsx:ts.JsxEmit.ReactJSX, module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 },
    }).outputText, { exports, require:name => mocks[name] ?? {} });
    return { changes, render() {
      cursor=0; effectiveMode=mode === 'dark' ? 'dark' : 'light';
      const root = exports.AppearanceSlider();
      const [target, lens] = root.children.children;
      const [rest, items] = target.children.children;
      if (lens) assert.equal(lens.children.target, target.ref);
      return {root, rest, lens, items:items.children};
    }};
  }
  const panExports = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/TabPan.ts', import.meta.url), 'utf8'), {
    compilerOptions: { module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 },
  }).outputText, { exports:panExports, require:name => mocks[name] ?? {} });
  mocks['./TabPan'] = panExports;
  vm.runInNewContext(ts.transpileModule(tabSource, { compilerOptions:{
    jsx:ts.JsxEmit.ReactJSX, module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022,
  } }).outputText, { exports, require: name => mocks[name] ?? {} });
  const widths = [];
  const onDragWidth = width => widths.push(width);
  return {
    anims, changes, widths, finishes, reduce: () => motionChange(true),
    render(active = requested ?? 'mibo', mode = 'light') {
      cursor=0; effectiveMode=mode;
      position ??= new mocks['react-native'].Animated.Value(layout.bottomTabs.findIndex(item => item.key === active));
      const tree = exports.BottomTabs({ active, position, onDragWidth, badges:{mibo:103},
        onChange: tab => { requested=tab; changes.push(tab); } });
      const [target, pill, overlay] = tree.children[1].children;
      const [capsule, rest, slots] = target.children.children;
      assert.equal(target.collapsable, false);
      assert.equal(tree.style[1].height, tabBarHeight + 18);
      assert.equal(tree.children[0].bottom, true);
      assert.equal(overlay.style[1].bottom, 18 + layout.tabBottomGap);
      if (pill.children) assert.equal(pill.children.target, target.ref);
      const badges = overlay.children;
      return { capsule, rest, slots, tabs: Array.from(slots, slot => slot.children), pill, badges,
        motion:pill.style[1].transform[0].translateX.value,
        centers:Array.from(slots, slot => slot.style[1].left + slot.style[1].width / 2) };
    },
  };
}

test('bottom nav keeps three accessible targets and one stationary icon per tab with a moving backdrop', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const mounted = mountBottomTabs();
  const { tabs, slots, rest, pill, badges, motion, centers, capsule } = mounted.render();
  assert.equal(capsule.type,'capsule');
  assert.equal(capsule.style[0].height,layout.tabCapsuleHeight);
  assert.equal(capsule.style[0].overflow,'hidden');
  assert.equal(capsule.style[0].borderRadius,radius.full);
  assert.equal(capsule.style[0].boxShadow,undefined);
  assert.ok(capsule.style[1].left > 0 && capsule.style[1].right > 0);
  assert.deepEqual(tabs.map(tab => tab.accessibilityLabel), ['MiBo','项目','功能']);
  assert.deepEqual(tabs.map(tab => tab.children.type), ['mibo-icon','project-icon','cloud-assets-icon']);
  assert.equal(pill.style[1].transform[1].scaleX.jelly,'sx');
  assert.equal(pill.style[1].transform[2].scaleY.jelly,'sy');
  assert.equal(pill.pointerEvents,'none');
  assert.equal(badges[0].children.children, '99+');
  assert.equal(tabs[0].accessibilityState.selected, true);
  assert.equal(pill.style[0].borderRadius, radius.full);
  assert.equal(rest.style[0].width / rest.style[0].height, pill.style[0].width / pill.style[0].height);
  assert.equal(pill.style[1].transform[1].scaleX.lift, pill.style[1].transform[2].scaleY.lift);
  assert.equal(rest.style[0].height, 44);
  assert.equal(rest.style[1].transform[0].translateX.value, motion);
  assert.equal(pill.children, false);
  assert.equal(pill.style[0].width, 82);
  assert.equal(pill.style[0].height, 64);
  assert.equal(pill.style[0].top, -6);
  tabs[0].onPressIn();
  const held = mounted.render().pill.children;
  assert.equal(held.type, 'lens');
  assert.equal(held.selection,true);
  assert.equal(held.bottomTab,true);
  assert.equal(held.opticsTheme,'light');
  assert.equal(held.radius,32);
  tabs[0].onPressOut();
  assert.equal(mounted.render().pill.children, false);
  assert.equal(pill.style[1].backgroundColor,undefined);
  assert.ok(slots.every(slot => !slot.style[0].boxShadow));
  assert.equal(tabs[0].children.size, 35);
  assert.equal(tabs[0].children.selected, true);
  assert.equal(tabs[1].children.color, bottomTabColors.light.idleInk);
  assert.equal(motion.x, 0);
  tabs[2].onPress();
  assert.deepEqual(mounted.changes, ['cloud-assets']);
  mounted.render('cloud-assets', 'dark').tabs[2].onPressIn();
  const dark = mounted.render('cloud-assets', 'dark');
  assert.equal(dark.motion, motion);
  assert.equal(dark.pill.children.type, 'lens');
  assert.equal(dark.pill.children.opticsTheme,'dark');
  assert.equal(dark.pill.children.selection,true);
  assert.equal(dark.tabs[0].children.selected, false);
  assert.equal(dark.tabs[2].accessibilityState.selected, true);
  assert.equal(dark.tabs[2].children.color, bottomTabColors.dark.selectedInk);
  assert.equal(mounted.anims.at(-1).toValue, 2);
  assert.ok(mounted.anims.at(-1).damping > 0 && mounted.anims.at(-1).stiffness > 0);
  assert.equal(mounted.anims.at(-1).useNativeDriver, true);
  assert.doesNotMatch(app, /<BottomTabs[^>]*miboStyle=/);
  assert.match(app, /const cloudTab = <FeatureHubScreen[^>]*bottomInset=\{bottomNavHeight\}\s+mibo=\{mibo\}/);
  assert.match(app, /if \(tab === 'cloud-assets'\) \{\s+setTab\('mibo'\);/);
  assert.match(app, /scenes=\{\{ mibo: miboTab, project: projectTab, 'cloud-assets': cloudTab \}\}/);
});

test('drag follows the finger both ways, commits once on release and restores on cancellation', () => {
  const mounted = mountBottomTabs();
  const { slots, motion, centers } = mounted.render('project');
  const pan = slots[1];
  const gesture = (dx, dy=0) => ({ dx, dy, numberActiveTouches:1 });
  assert.equal(slots[0].onPanResponderGrant, undefined);
  assert.equal(pan.onMoveShouldSetPanResponderCapture(null, gesture(3)), false);
  assert.equal(pan.onMoveShouldSetPanResponderCapture(null, gesture(8, 20)), false);
  assert.equal(pan.onMoveShouldSetPanResponderCapture(null, gesture(8)), true);
  pan.onPanResponderGrant();
  pan.children.onPressOut();
  assert.equal(mounted.render('project').pill.children.type, 'lens');
  assert.ok(motion.x > 1);
  assert.equal(mounted.widths.at(-1), 390);
  pan.onPanResponderMove(null, gesture(17));
  assert.equal(motion.x, 1 + 25 / (centers[2] - centers[1]));
  pan.onPanResponderMove(null, gesture(-33));
  assert.ok(Math.abs(motion.x - (1 - 25 / (centers[1] - centers[0]))) < 1e-10);
  assert.deepEqual(mounted.changes, []);
  pan.onPanResponderTerminate();
  assert.equal(mounted.render('project').pill.children, false);
  assert.equal(motion.x, 1);
  assert.equal(mounted.widths.at(-1), 0);
  pan.onPanResponderGrant();
  pan.onPanResponderMove(null, gesture(999));
  assert.equal(motion.x, 2);
  pan.onPanResponderRelease(null, gesture(999));
  pan.onPanResponderRelease(null, gesture(999));
  assert.deepEqual(mounted.changes, ['cloud-assets']);
  const next = mounted.render();
  assert.equal(next.tabs[2].accessibilityState.selected, true);
  mounted.reduce();
  next.tabs[0].onPress();
  const count = mounted.anims.length;
  assert.equal(mounted.render().motion.x, 0);
  assert.equal(mounted.anims.length, count);
});

test('drag updates before release even when the native animation readback never arrives', () => {
  const mounted = mountBottomTabs();
  const { slots, motion, centers } = mounted.render('mibo');
  motion.stopAnimation = () => {};
  const pan = slots[0];
  motion.setValue(0.25);
  pan.onPanResponderGrant();
  pan.onPanResponderMove(null, { dx: (centers[1]-centers[0]) / 2 });
  assert.ok(Math.abs(motion.x - 0.75) < 1e-6);
  assert.deepEqual(mounted.changes, []);
  pan.onPanResponderTerminate();
  assert.equal(motion.x, 0);
});

test('a page change during a drag cancels the old gesture and restores the shared position', () => {
  const mounted = mountBottomTabs();
  const { slots, motion } = mounted.render('mibo');
  slots[0].onPanResponderGrant();
  slots[0].onPanResponderMove(null, { dx: 65 });
  assert.ok(motion.x > 0 && motion.x < 1);
  mounted.render('cloud-assets');
  assert.equal(motion.x, 2);
  slots[0].onPanResponderRelease(null, { dx: 65 });
  assert.deepEqual(mounted.changes, []);
  assert.equal(motion.x, 2);
});

test('MiBo tab draws the six open and smiling pairs, with the nap and legacy fallback mapped safely', async () => {
  const art = await import('../src/components/mibo-tab-art.ts');
  const source = readFileSync(new URL('../src/components/MiBoTabIcon.tsx', import.meta.url), 'utf8');
  const exports = {};
  const jsx = (type, props) => ({ type, ...props });
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, { exports, require: name => name === 'react/jsx-runtime'
    ? {jsx, jsxs:jsx} : name === './mibo-tab-art' ? art : { SvgXml:'svg' } });
  const draw = (style, selected=false) => exports.MiBoTabIcon({ style, size:bottomTabIconSize.mibo, selected });
  const images = new Set();
  for (const [style, pair] of Object.entries(art.portraits)) {
    assert.equal(draw(style).xml, pair.open);
    assert.equal(draw(style,true).xml, pair.smile);
    images.add(pair.open);
    images.add(pair.smile);
  }
  assert.equal(images.size,12);
  assert.equal(JSON.stringify(draw('catgirl-nap')), JSON.stringify(draw('catgirl')));
  assert.equal(JSON.stringify(draw(undefined)), JSON.stringify(draw('maid')));
  assert.equal(JSON.stringify(draw('constructor')), JSON.stringify(draw('maid')));
});

test('adjacent screens stay mounted through spring settling and interrupted completions', () => {
  const mounted = mountBottomTabs({ defer: true });
  const { slots } = mounted.render();
  const pan = slots[0];
  pan.onPanResponderGrant();
  pan.onPanResponderMove(null, {dx: 28});
  pan.onPanResponderRelease(null, {dx: 28});
  assert.equal(mounted.widths.at(-1), 390);
  pan.onPanResponderGrant();
  mounted.finishes.shift()({finished:true});
  assert.equal(mounted.widths.at(-1), 390);
  pan.onPanResponderTerminate();
  mounted.finishes.shift()({finished:true});
  assert.equal(mounted.widths.at(-1), 0);
});

test('tap during settling exits the drag layout immediately and ignores the old spring', () => {
  const mounted = mountBottomTabs({ defer: true });
  const { slots } = mounted.render();
  const pan = slots[0];
  pan.onPanResponderGrant();
  pan.onPanResponderMove(null, { dx: 83 });
  pan.onPanResponderRelease(null, { dx: 83 });
  const project = mounted.render();
  assert.equal(mounted.widths.at(-1), 390);
  project.tabs[2].onPress();
  assert.equal(mounted.widths.at(-1), 0);
  const features = mounted.render();
  assert.equal(features.tabs[2].accessibilityState.selected, true);
  features.slots[2].onPanResponderGrant();
  mounted.finishes.shift()({ finished: true });
  assert.equal(mounted.widths.at(-1), 390);
});

test('screen fade extends the previous distance by one third across gesture and button insets', () => {
  for (const inset of [0, 8, 18, 32, 48]) {
    const fade = layout.screenEdgeFade(inset);
    assert.equal(fade, 2 * Math.min(24, 12 + inset) * 4 / 3);
  }
  for (const screen of ['MiBoScreen', 'ChatScreen']) {
    const source = readFileSync(new URL(`../src/screens/${screen}.tsx`, import.meta.url), 'utf8');
    assert.doesNotMatch(source, /ChatBottomFade/);
    assert.match(source, /bottomInset=\{floatingHeight \+ floaterBottom\}/);
  }
});

test('appearance rests behind labels and only refracts during press, drag and release', () => {
  const mounted = mountBottomTabs({appearance:true});
  const {root, rest, lens, items} = mounted.render();
  assert.equal(lens, false);
  assert.equal(rest.style[0].height, 44);
  assert.equal(rest.style[1].backgroundColor, lightColors.composerActive);
  items[0].onPressIn();
  assert.equal(mounted.render().lens.children.bottomTab, true);
  root.onPanResponderGrant();
  items[0].onPressOut();
  root.onPanResponderMove(null, {dx:125,vx:0.9});
  assert.equal(mounted.render().lens.children.selection, true);
  root.onPanResponderRelease(null, {dx:125});
  assert.deepEqual(mounted.changes, ['dark']);
  const dark = mounted.render();
  assert.equal(dark.lens, false);
  assert.equal(dark.rest.style[1].backgroundColor, darkColors.composerActive);
  dark.items[1].onPressIn();
  assert.equal(mounted.render().lens.children.opticsTheme, 'dark');
  dark.items[1].onPressOut();
  assert.equal(mounted.render().lens, false);
  dark.root.onPanResponderGrant();
  dark.root.onPanResponderTerminate();
  assert.equal(mounted.render().lens, false);
  dark.items[2].onPress();
  assert.deepEqual(mounted.changes, ['dark','auto']);
});
