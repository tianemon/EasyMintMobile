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

test('49dp bottom bar does not consume the clearance for list actions', () => {
  assert.equal(tabBarHeight, 49);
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

test('light selection is pure white and dark selection is soft white, with black ink in both', () => {
  assert.equal(bottomTabColors.light.selectedFill.toLowerCase(), '#ffffff');
  assert.equal(bottomTabColors.dark.selectedFill.toLowerCase(), '#e5e5e5');
  for (const palette of Object.values(bottomTabColors)) assert.equal(palette.selectedInk.toLowerCase(), '#000000');
  assert.equal(bottomTabColors.light.idleInk, darkColors.textInverse);
  assert.equal(bottomTabColors.dark.idleInk, lightColors.textInverse);
});

function mountBottomTabs() {
  const tabSource = readFileSync(new URL('../src/components/BottomTabs.tsx', import.meta.url), 'utf8');
  const exports = {};
  const jsx = (type, props) => ({ type, ...props });
  const hooks = [];
  const anims = [];
  const changes = [];
  let effectiveMode = 'light';
  let cursor = 0;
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
      Pressable:'pressable', View:'view', StyleSheet:{create: styles => styles},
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
        timing:(value, config) => ({ start() { anims.push(config); value.setValue(config.toValue); } }),
      },
      Easing:{cubic:'cubic', out: x => x},
      PanResponder:{create: panHandlers => ({panHandlers})},
      AccessibilityInfo:{
        isReduceMotionEnabled: async () => false,
        addEventListener: (_, listener) => { motionChange = listener; return { remove() {} }; },
      },
    },
    './Typography': { Text:'text' }, './NavigationBarBackdrop': { NavigationBarBackdrop:'backdrop' },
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
  return {
    anims, changes, reduce: () => motionChange(true),
    render(active = requested ?? 'mibo', mode = 'light') {
      cursor=0; effectiveMode=mode;
      const tree = exports.BottomTabs({ active, miboStyle:'overtime', badges:{mibo:103},
        onChange: tab => { requested=tab; changes.push(tab); } });
      const [pill, slots, overlay] = tree.children[1].children;
      const badges = overlay.children;
      return { slots, tabs: Array.from(slots, slot => slot.children), pill, badges,
        motion:pill.style[1].transform[0].translateX.value,
        centers:Array.from(slots, slot => slot.style[1].left + slot.style[1].width / 2) };
    },
  };
}

test('bottom nav keeps three accessible targets and one stationary icon per tab with a moving backdrop', () => {
  const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');
  const mounted = mountBottomTabs();
  const { tabs, pill, badges, motion, centers } = mounted.render();
  assert.deepEqual(tabs.map(tab => tab.accessibilityLabel), ['MiBo','项目','云端资产']);
  assert.deepEqual(tabs.map(tab => tab.children.type), ['mibo-icon','project-icon','cloud-assets-icon']);
  assert.equal(tabs[0].children.style, 'overtime');
  assert.equal(badges[0].children.children, '99+');
  assert.equal(tabs[0].accessibilityState.selected, true);
  assert.equal(pill.style[0].borderRadius, radius.full);
  assert.equal(pill.style[0].width, 58);
  assert.equal(pill.style[0].height, 44);
  assert.equal(pill.children, undefined);
  assert.equal(tabs[0].children.size, 28);
  assert.equal(pill.style[1].backgroundColor, bottomTabColors.light.selectedFill);
  assert.equal(tabs[0].children.color, bottomTabColors.light.selectedInk);
  assert.equal(tabs[1].children.color, bottomTabColors.light.idleInk);
  assert.equal(motion.x, 0);
  tabs[2].onPress();
  assert.deepEqual(mounted.changes, ['cloud-assets']);
  mounted.render('cloud-assets', 'dark');
  const dark = mounted.render('cloud-assets', 'dark');
  assert.equal(dark.motion, motion);
  assert.equal(dark.pill.style[1].backgroundColor, bottomTabColors.dark.selectedFill);
  assert.equal(dark.tabs[0].children.color, bottomTabColors.dark.idleInk);
  assert.equal(dark.tabs[2].accessibilityState.selected, true);
  assert.equal(dark.tabs[2].children.color, bottomTabColors.dark.selectedInk);
  assert.equal(mounted.anims.at(-1).toValue, 2);
  assert.equal(mounted.anims.at(-1).useNativeDriver, true);
  assert.match(app, /<BottomTabs[^>]*miboStyle=\{mibo\.view\?\.profile\.style\}/);
  assert.match(app, /const cloudTab = <FeatureHubScreen bottomInset=\{bottomNavHeight\} \/>/);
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
  pan.onPanResponderMove(null, gesture(25));
  assert.equal(motion.x, 1 + 25 / (centers[2] - centers[1]));
  pan.onPanResponderMove(null, gesture(-25));
  assert.ok(Math.abs(motion.x - (1 - 25 / (centers[1] - centers[0]))) < 1e-10);
  assert.deepEqual(mounted.changes, []);
  pan.onPanResponderTerminate();
  assert.equal(motion.x, 1);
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

test('MiBo tab draws the six mouth variants, with the nap and legacy fallback mapped safely', () => {
  const source = readFileSync(new URL('../src/components/MiBoTabIcon.tsx', import.meta.url), 'utf8');
  const exports = {};
  const jsx = (type, props) => ({ type, ...props });
  vm.runInNewContext(ts.transpileModule(source, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  } }).outputText, { exports, require: name => name === 'react/jsx-runtime'
    ? {jsx, jsxs:jsx} : {default:'svg', Circle:'circle', G:'g', Path:'path'} });
  const draw = style => exports.MiBoTabIcon({ style, size:28, color:'theme-ink' });
  const shapes = ['maid','energy','overtime','builder','teacher','catgirl'].map(draw);
  assert.equal(new Set(shapes.map(shape => JSON.stringify(shape.children))).size, 6);
  assert.ok(shapes.every(shape => shape.stroke === 'theme-ink' && shape.width === 28 && shape.viewBox === '0 0 256 256'));
  const assets = JSON.stringify(shapes);
  assert.ok(assets.includes('"fill":"theme-ink"') && !assets.includes('#000'));
  assert.equal(JSON.stringify(draw('catgirl-nap')), JSON.stringify(draw('catgirl')));
  assert.equal(JSON.stringify(draw(undefined)), JSON.stringify(draw('maid')));
  assert.equal(JSON.stringify(draw('constructor')), JSON.stringify(draw('maid')));
});
