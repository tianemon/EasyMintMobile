import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

function mount({ system = 'light', stored = 'auto', reduced = false, osName = 'android' } = {}) {
  const hooks = [], effects = [], saved = [], animations = [], contexts = [];
  const child = { name: 'same-mounted-page' };
  let index = 0, shown = true;
  const memo = (make, deps) => {
    const slot = index++;
    if (!hooks[slot]?.deps.every((value, i) => value === deps[i])) hooks[slot] = { deps, value: make() };
    return hooks[slot].value;
  };
  const effect = (fn, deps) => {
    const slot = index++;
    if (hooks[slot]?.deps.every((value, i) => value === deps[i])) return;
    effects.push(() => {
      hooks[slot]?.stop?.();
      hooks[slot] = { deps, stop: fn() };
    });
  };
  const jsx = (type, props) => ({ type, ...props });
  const modules = {
    react: {
      createContext(value) {
        const context = { value, Provider: 'provider' };
        contexts.push(context);
        return context;
      },
      useContext: context => context.value,
      useMemo: memo, useCallback: (fn, deps) => memo(() => fn, deps),
      useRef: current => hooks[index++] ??= { current },
      useEffect: effect, useLayoutEffect: effect,
      useState(value) {
        const slot = index++;
        if (!(slot in hooks)) hooks[slot] = value;
        return [hooks[slot], next => { hooks[slot] = next; }];
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': {
      StyleSheet: { create: x => x, absoluteFill: 'fill' }, View: 'view', Platform: { OS: osName }, useColorScheme: () => system, unstable_batchedUpdates: run => run(),
      Easing: { inOut: fn => fn },
      useAnimatedValue: initial => hooks[index++] ??= {
        value: initial, listeners: new Set(),
        setValue(value) { this.value = value; for (const cb of this.listeners) cb({ value }); },
        interpolate: config => config,
        addListener(cb) { this.listeners.add(cb); return cb; },
        removeListener(cb) { this.listeners.delete(cb); },
      },
      Animated: {
        View: 'animated',
        timing(progress, config) {
          const motion = { from: progress.value, to: config.toValue, config, progress,
            start(cb) { this.end = cb; animations.push(this); },
            stop() { this.stopped = true; this.end({ finished: false }); },
            finish() { progress.setValue(config.toValue); this.end({ finished: true }); } };
          return motion;
        },
      },
    },
    '../components/Typography': { Text: 'text' },
    '../components/Glass': { Glass: 'glass' },
    'react-native-svg': { default: 'svg', Defs: 'defs', RadialGradient: 'gradient', Rect: 'rect', Stop: 'stop' },
    '../../modules/mint-lens/android/src/main/assets/em-liquid-app.json': {
      default: JSON.parse(read('modules/mint-lens/android/src/main/assets/em-liquid-app.json')),
    },
    './theme-preference': {
      loadThemeMode: async () => stored,
      saveThemeMode: async mode => { saved.push(mode); },
    },
    '../components/useReduceMotion': { useReduceMotion: () => reduced },
  };
  for (const [file, name] of [
    ['theme/tokens.ts', './tokens'], ['theme/theme-palettes.ts', './theme-palettes'],
    ['theme/useThemeMotion.ts', './useThemeMotion'], ['theme/theme-context.tsx', './theme-context'],
    ['theme/SettingsThemePaint.tsx', '../theme/SettingsThemePaint'], ['components/AmbientBackground.tsx', 'ambient'],
  ]) {
    const exported = {};
    const js = ts.transpileModule(read('src/' + file), { compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: false,
    } }).outputText;
    vm.runInNewContext(js, {
      require: name => name.startsWith('../theme/') && modules['./' + name.split('/').at(-1)]
        ? modules['./' + name.split('/').at(-1)] : modules[name], exports: exported,
    });
    modules[name] = exported;
  }
  function render() {
    index = 0;
    const tree = modules['./theme-context'].ThemeProvider({ children: child });
    effects.splice(0).forEach(run => run());
    assert.equal(tree.children.children.children, child); // Only one UI tree and no veil.
    contexts[0].value = tree.value;
    contexts[1].value = tree.children.value;
    contexts[2].value = tree.children.children.value;
    contexts[3].value = shown;
    return tree.value;
  }
  const label = () => {
    const props = { tone: 'textSecondary', children: '外观' };
    return modules['../theme/SettingsThemePaint'].SettingsText(props);
  };
  function ambient() {
    const layer = modules.ambient.SettingsAmbientBackground({ idle: false });
    return layer && typeof layer.type === 'function' ? layer.type(layer) : layer;
  }
  function idleAmbient(style) {
    const layer = modules.ambient.AmbientBackground({ style });
    return layer.type(layer);
  }
  function glass() {
    const result = modules['../theme/SettingsThemePaint'].SettingsGlass({});
    return result.animatedFill;
  }
  const chrome = token => modules['../theme/SettingsThemePaint'].useChromeColor(token);
  return { render, glass, label, ambient, idleAmbient, chrome, animations, saved, ...modules['./tokens'], ...modules['./theme-palettes'],
    os: value => { system = value; },
    visible: value => { shown = value; },
    reduce: () => { reduced = true; },
    progress: () => contexts[1].value.progress,
    setMode: mode => contexts[2].value.setMode(mode),
  };
}

test('startup restores the exact saved colors on the first ready frame, with no transition', async () => {
  const { render, animations, darkColors, darkShadow, saved } = mount({ stored: 'dark' });
  assert.equal(render().ready, false);
  await Promise.resolve();
  const ready = render();
  assert.equal(ready.ready, true);
  assert.equal(ready.colors, darkColors);
  assert.equal(ready.shadow, darkShadow);
  assert.equal(animations.length, 0);
  assert.deepEqual(saved, []);
});

test('header, system icon mode and text share one native clock and switch only at the contrast threshold', async () => {
  const { render, glass, label, ambient, idleAmbient, animations, visible, progress, setMode, saved, lightColors, darkColors, mistPalettes, chrome } = mount();
  render(); await Promise.resolve(); const before = render(); setMode('dark');
  const original = render();
  assert.equal(original, before);
  assert.equal(original.colors, lightColors);
  assert.equal(animations[0].config.useNativeDriver, true);
  assert.equal(glass().outputRange[0], mistPalettes[0].glassFillStrong);
  assert.equal(glass().outputRange[1], mistPalettes[16].glassFillStrong);
  const background = idleAmbient({});
  assert.equal(background.children[1].style[2].opacity.outputRange[1], 1);
  const backdrop = ambient();
  assert.equal(backdrop.children[0].colors, mistPalettes[0]);
  assert.equal(backdrop.children[1].children.colors, mistPalettes[16]);
  for (const token of ['glassFillStrong','sectionPill','settingsActionFill']) {
    const paint = chrome(token);
    assert.deepEqual(Array.from(paint.outputRange), [lightColors[token], darkColors[token]]);
  }
  label();
  assert.equal(progress().listeners.size, 1);
  const samples = [0.15, 0.3, 0.55, 0.59, 0.75, 0.95].map(value => {
    progress().setValue(value);
    assert.equal(render().effectiveMode, value >= 0.58 ? 'dark' : 'light');
    return label().style[1].color;
  });
  assert.deepEqual(samples, [...Array(3).fill(mistPalettes[0].textSecondary), ...Array(3).fill(mistPalettes[16].textSecondary)]);
  assert.equal(render().colors, darkColors);
  progress().setValue(0.45);
  assert.equal(render().colors, lightColors);
  assert.equal(label().style[1].color, mistPalettes[0].textSecondary);
  visible(false);
  render(); label();
  assert.equal(ambient(), null);
  assert.equal(glass(), undefined);
  assert.ok(chrome('glassFillStrong'));
  animations[0].finish();
  assert.equal(progress().listeners.size, 0);
  assert.equal(render().colors, darkColors);
  assert.deepEqual(saved, ['dark']);
});

test('rapid retargeting cancels stale finalization and reuses current native progress', async () => {
  const { render, progress, lightColors, animations, saved, setMode } = mount();
  render(); await Promise.resolve(); const before = render(); setMode('dark');
  render();
  progress().setValue(0.63);
  setMode('light');
  assert.equal(render().effectiveMode, 'dark');
  progress().setValue(0.4);
  assert.equal(render().colors, lightColors);
  assert.ok(animations[0].stopped);
  assert.equal(animations[1].from, 0.63);
  assert.equal(animations[1].to, 0);
  animations[0].end({ finished: true });
  animations[1].finish();
  assert.equal(render().colors, lightColors);
  assert.deepEqual(saved, ['dark', 'light']);
});

test('auto follows system changes; reduced motion snaps immediately without saving preferences', async () => {
  const { render, os, reduce, animations, saved, darkColors, lightColors } = mount();
  render(); await Promise.resolve(); render();
  os('dark');
  assert.equal(render().colors, lightColors);
  assert.equal(animations[0].to, 1);
  reduce();
  assert.equal(render().colors, darkColors);
  assert.ok(animations[0].stopped);
  os('light');
  assert.equal(render().colors, lightColors);
  assert.equal(animations.length, 1);
  assert.deepEqual(saved, []);
});

test('solid backdrop covers safe areas and only blends the two theme endpoints', async () => {
  for (const osName of ['android', 'ios']) {
    const style = { bottom: -22 };
    const { render, idleAmbient, ambient, setMode, lightColors, darkColors } = mount({ osName });
    render(); await Promise.resolve(); render();
    const idle = idleAmbient(style);
    assert.equal(idle.type, 'view');
    assert.equal(idle.style[2], style);
    assert.equal(idle.style[1].backgroundColor, lightColors.content);
    assert.equal(idle.children, undefined);
    assert.equal(idle.pointerEvents, 'none');
    setMode('dark');
    render();
    const blend = ambient();
    const layers = [blend.children[0], blend.children[1].children].map(layer => layer.type(layer));
    assert.deepEqual(layers.map(layer => layer.style[1].backgroundColor), ['#f2f2f4', '#141415']);
    assert.equal(layers[1].style[1].backgroundColor, darkColors.content);
    assert.ok(layers.every(layer => !layer.children));
  }
});

test('neutral controls, online status, and MiBo message colours stay distinct', () => {
  const { lightColors, darkColors } = mount();
  for (const [palette, blue] of [[lightColors, '#E3F1FB'], [darkColors, '#02253B']]) {
    assert.equal(palette.miboUserBubbleBg, blue);
    for (const key of ['accent', 'textPrimary', 'content', 'switchOff', 'miboReplyBubbleBg', 'settingsActionFill']) {
      const channels = palette[key].slice(1).match(/../g).map(pair => parseInt(pair, 16));
      assert.ok(Math.max(...channels) - Math.min(...channels) <= 6, key);
    }
    assert.notEqual(palette.settingsConnected, palette.accent);
    assert.notEqual(palette.content, palette.miboReplyBubbleBg);
    assert.notEqual(palette.accent, palette.textInverse);
  }
});
