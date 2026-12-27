import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const read = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');
const jsx = (type, props) => ({ type, ...props });
function load(file, modules = {}, testExports = '') {
  const exports = {};
  const js = ts.transpileModule(read('src/' + file) + testExports, { compilerOptions: {
    jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: false,
  } }).outputText;
  vm.runInNewContext(js, { exports, require: name => modules[name] ?? {} });
  return exports;
}
const preset = JSON.parse(read('modules/mint-lens/android/src/main/assets/em-liquid-app.json'));
const tokens = load('theme/tokens.ts', {
  '../../modules/mint-lens/android/src/main/assets/em-liquid-app.json': { default: preset },
});
const android = {
  'react/jsx-runtime': { jsx, jsxs: jsx },
  react: { memo: component => component, useState: initial => [initial, () => {}], useId: () => 'r0' },
  'react-native': { StyleSheet: { create: styles => styles }, Switch: 'native-switch' },
  '../theme/tokens': tokens,
};
test('native switches keep their actions and contrast without using the connection color', () => {
  for (const colors of [tokens.lightColors, tokens.darkColors]) {
    const { NeutralSwitch } = load('components/NeutralSwitch.tsx', {
      ...android, '../theme/theme-context': { useTheme: () => ({ colors }) },
    });
    const toggle = () => {};
    for (const value of [false,true]) {
      const control = NeutralSwitch({ value, disabled: !value, onValueChange: toggle });
      assert.equal(control.type, 'native-switch');
      assert.equal(control.value, value);
      assert.equal(control.disabled, !value);
      assert.equal(control.onValueChange, toggle);
      assert.notEqual(control.trackColor[value], control.thumbColor);
      assert.notEqual(control.trackColor[value], colors.settingsConnected);
    }
  }
});

test('MiBo single-line height accommodates the existing composer lens; only padding grows', () => {
  const { makeStyles, MIN_INPUT_HEIGHT, MAX_INPUT_HEIGHT, COMPOSER_RADIUS, composerHitSlop } = load(
    'components/MiBoComposer.tsx', android,
    '\nexport { makeStyles, MIN_INPUT_HEIGHT, MAX_INPUT_HEIGHT, COMPOSER_RADIUS, composerHitSlop };',
  );
  const { card, sendTarget, input, voice, add } = makeStyles(tokens.darkColors);
  assert.equal(card.minHeight, 48);
  assert.equal(card.minHeight, MIN_INPUT_HEIGHT + 2 * card.paddingVertical);
  const hits = composerHitSlop;
  assert.ok(hits.voice.right + hits.send.left <= card.gap + sendTarget.marginLeft);
  assert.ok(hits.add.right <= card.gap && hits.voice.left <= card.gap);
  for (const [button, hit] of [[add,hits.add], [voice,hits.voice], [sendTarget,hits.send]]) {
    assert.equal(hit.top + button.height + hit.bottom, card.minHeight);
  }
  assert.equal(input.minHeight, sendTarget.height);
  assert.equal(input.maxHeight, MAX_INPUT_HEIGHT);
  assert.equal(card.borderRadius, COMPOSER_RADIUS);
  assert.equal(COMPOSER_RADIUS, preset.parameters.radius);
  assert.equal(tokens.lightColors.liquidClearFill, 'rgba(0,0,0,' + preset.parameters.tintLight + ')');
  assert.equal(tokens.darkColors.liquidClearFill, 'rgba(0,0,0,' + preset.parameters.tintDark + ')');
});

test('both sides share rounded geometry, including the SVG cut-out for reactions', () => {
  for (const height of [43, 102]) {
    const { makeStyles, BubbleNotch } = load('screens/MiBoChat.tsx', {
      ...android, react: { ...android.react, useState: () => [{ width: 250, height }, () => {}] },
    }, '\nexport { makeStyles, BubbleNotch };');
    const { bubble, userBubble, replyBubble } = makeStyles(tokens.lightColors);
    for (const [outgoing, style] of [[true,userBubble],[false,replyBubble]]) {
      const shape = { ...bubble, ...style };
      assert.equal(shape.borderRadius, 24);
      assert.equal(shape.borderBottomRightRadius, undefined);
      assert.equal(shape.flexShrink, 0);
      const svg = BubbleNotch({ outgoing, fill: shape.backgroundColor }).children;
      const path = svg.children[1];
      const r = Math.min(height / 2, shape.borderRadius);
      assert.equal(path.fill, shape.backgroundColor);
      assert.equal(path.d.split('A' + r + ' ' + r + ' 0 0 1').length - 1, 4);
    }
  }
});

test('only the default mobile paper skin inherits app surfaces, leaving editor scripts unchanged', () => {
  const { withMobilePalette } = load('theme/paper.ts', { './tokens': tokens });
  const html = read('assets/mibo-pages.html');
  const styled = withMobilePalette(html);
  assert.equal(styled.split('</head>')[1], html.split('</head>')[1]);
  for (const dark of [false,true]) {
    const prefix = '.pp-root[data-mobile="true"][data-look="classic"][data-dark="' + dark + '"]';
    assert.ok(styled.includes(prefix));
    const rule = styled.split(prefix).at(-1).split('}')[0];
    assert.ok(rule.includes('--pp-bg: ' + (dark ? tokens.darkColors : tokens.lightColors).content));
  }
});

test('Android input separates its translucent selection from the cursor, respecting per-field colours', () => {
  const colors = tokens.darkColors;
  const { TextInput } = load('components/Typography.tsx', {
    ...android,
    react: { createContext: () => ({}), forwardRef: fn => fn, useContext: () => false },
    'react-native': { TextInput: 'input', Platform: { OS: 'android' }, StyleSheet: { flatten: s => s } },
    '../theme/theme-context': { useTheme: () => ({ colors }) },
  });
  const input = TextInput({});
  assert.equal(input.selectionColor, colors.textSelection);
  assert.equal(input.cursorColor, colors.textPrimary);
  assert.equal(input.selectionHandleColor, colors.textSecondary);
  assert.equal(TextInput({cursorColor: colors.accent}).cursorColor, colors.accent);
});
