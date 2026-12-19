import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props) => ({type, ...props});
const descendants = tree => Array.isArray(tree) ? tree.flatMap(descendants)
  : tree && typeof tree === 'object' ? [tree, ...descendants(tree.children)] : [];
const { outputText } = ts.transpileModule(readFileSync(new URL('../src/screens/CloudAssetsScreen.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS },
});
const exports = {};
const modules = {
  'react/jsx-runtime': { jsx, jsxs: jsx },
  'react-native': { ScrollView:'scroll', StyleSheet:{create: x => x}, View:'view' },
  'react-native-safe-area-context': { useSafeAreaInsets: () => ({top:25}) },
  '../components/Header': { Header: 'header' },
  '../components/PressableScale': { PressableScale: 'button' },
  '../components/icons': { CloudAssetsIcon: 'cloud-icon' },
  '../components/Typography': { Text: 'text' },
  '../theme/theme-context': { useThemedStyles: f => f({}), useTheme: () => ({colors:{}}) },
  '../theme/tokens': { fontSize:{body:14}, radius:{lg:8}, space:{s2:8,s4:16,s6:24} },
};
vm.runInNewContext(outputText, { exports, require: n => modules[n] });

test('third tab shows only the coming-soon notice without tiles or buttons', () => {
  const tree = exports.FeatureHubScreen({ bottomInset: 51 });
  const nodes = descendants(tree);
  assert.equal(nodes.find(n => n.type === 'header').title, '功能');
  assert.equal(nodes.find(n => n.type === 'header').onBack, undefined);
  assert.deepEqual(nodes.filter(n => n.type === 'text').map(n => n.children), ['更多功能即将上线']);
  assert.equal(nodes.filter(n => n.type === 'view').length, 2);
  assert.ok(!nodes.some(n => n.type === 'button' || n.type === 'cloud-icon' || n.onPress));
  assert.equal(tree.style[1].paddingTop, 25);
  assert.equal(tree.style[1].paddingBottom, 51);
});
