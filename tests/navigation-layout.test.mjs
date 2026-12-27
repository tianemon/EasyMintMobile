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

test('tab selection contrasts with each solid canvas and uses contrasting ink on each ceramic surface', () => {
  for (const [mode, colors] of [['light',lightColors],['dark',darkColors]]) {
    const tab = bottomTabColors[mode];
    assert.equal(tab.selectedInk, mode === 'light' ? colors.black : '#ffffff');
    assert.notEqual(tab.selectedFill, colors.content);
    assert.equal(tab.idleInk, colors.textSecondary);
    assert.equal(tab.selectedFill, mode === 'light' ? '#f6f6f8' : '#212226');
  }
});

function mountBottomTabs({ defer = false } = {}) {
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
        spring:(value, config) => ({ start(done) { anims.push(config); value.setValue(config.toValue); if (defer) finishes.push(done); else done?.({finished:true}); } }),
      },
      Easing:{cubic:'cubic', out: x => x},
      PanResponder:{create: panHandlers => ({panHandlers})},
      AccessibilityInfo:{
        isReduceMotionEnabled: async () => false,
        addEventListener: (_, listener) => { motionChange = listener; return { remove() {} }; },
      },
    },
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
      const [pill, slots, overlay] = tree.children[1].children;
      const badges = overlay.children;
      return { capsule: tree.children[0].children[1], slots, tabs: Array.from(slots, slot => slot.children), pill, badges,
        motion:pill.style[1].transform[0].translateX.value,
        centers:Array.from(slots, slot => slot.style[1].left + slot.style[1].width / 2) };
    },
  };
}

test('bottom nav keeps three accessible targets and one stationary icon per tab with a moving backdrop', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const mounted = mountBottomTabs();
  const { tabs, slots, pill, badges, motion, centers, capsule } = mounted.render();
  assert.equal(capsule.type,'capsule');
  assert.equal(capsule.style[0].height,layout.tabCapsuleHeight);
  assert.equal(capsule.style[0].overflow,'hidden');
  assert.equal(capsule.style[0].borderRadius,radius.full);
  assert.equal(capsule.style[0].boxShadow,undefined);
  assert.ok(capsule.style[1].left > 0 && capsule.style[1].right > 0);
  assert.deepEqual(tabs.map(tab => tab.accessibilityLabel), ['MiBo','项目','功能']);
  assert.deepEqual(tabs.map(tab => tab.children.children.type), ['mibo-icon','project-icon','cloud-assets-icon']);
  for (const [i, tab] of tabs.entries()) {
    const scale = tab.children.style.transform[0].scale;
    assert.equal(scale.value, motion);
    assert.equal(scale.inputRange[1], i);
    assert.deepEqual(Array.from(scale.outputRange), [1, 0.9, 1]);
  }
  assert.equal(pill.style[0].overflow, 'hidden');
  assert.equal(badges[0].children.children, '99+');
  assert.equal(tabs[0].accessibilityState.selected, true);
  assert.equal(pill.style[0].borderRadius, radius.full);
  assert.equal(pill.style[0].width, 58);
  assert.equal(pill.style[0].height, 44);
  assert.equal(pill.children.type, 'image');
  assert.equal(pill.children.style.width, 58);
  assert.equal(pill.children.style.height, 44);
  assert.equal(pill.style[1].backgroundColor, '#f6f6f8');
  assert.equal(pill.children.fadeDuration, 0);
  assert.ok(slots.every(slot => !slot.style[0].boxShadow));
  assert.equal(tabs[0].children.children.size, 35);
  assert.equal(pill.style[1].backgroundColor, bottomTabColors.light.selectedFill);
  assert.equal(tabs[0].children.children.selected, true);
  assert.equal(tabs[1].children.children.color, bottomTabColors.light.idleInk);
  assert.equal(motion.x, 0);
  tabs[2].onPress();
  assert.deepEqual(mounted.changes, ['cloud-assets']);
  mounted.render('cloud-assets', 'dark');
  const dark = mounted.render('cloud-assets', 'dark');
  assert.equal(dark.motion, motion);
  assert.equal(dark.pill.children.type, 'image');
  assert.equal(dark.tabs[2].children.style.transform[0].scale.value, motion);
  assert.equal(dark.pill.style[1].backgroundColor, bottomTabColors.dark.selectedFill);
  assert.equal(dark.tabs[0].children.children.selected, false);
  assert.equal(dark.tabs[2].accessibilityState.selected, true);
  assert.equal(dark.tabs[2].children.children.color, bottomTabColors.dark.selectedInk);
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
  assert.ok(motion.x > 1);
  assert.equal(mounted.widths.at(-1), 390);
  pan.onPanResponderMove(null, gesture(17));
  assert.equal(motion.x, 1 + 25 / (centers[2] - centers[1]));
  pan.onPanResponderMove(null, gesture(-33));
  assert.ok(Math.abs(motion.x - (1 - 25 / (centers[1] - centers[0]))) < 1e-10);
  assert.deepEqual(mounted.changes, []);
  pan.onPanResponderTerminate();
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

test('messages fade behind the composer and are gone before the tab capsule, also with the keyboard open', () => {
  for (const inset of [0, 32, tabBarHeight]) {
    for (const dock of [60, 102, 144, 240]) {
      const {height, fade} = layout.chatFade(dock, inset);
      assert.equal(height - fade, inset + layout.composerGap);
      assert.ok(height <= inset + dock);
      assert.ok(fade >= 48 && fade <= 144);
    }
  }
  assert.equal(layout.chatFade(60, tabBarHeight).height,124);
});
