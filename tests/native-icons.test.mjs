import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import React from 'react';
import * as runtime from 'react/jsx-runtime';

// Load the actual React Native Lucide exports and icon components in memory.
// Stub only the native surfaces, hook environment and theme; do not mount Android.
const bundle = buildSync({
  entryPoints: [fileURLToPath(new URL('../src/components/icons.tsx', import.meta.url))],
  bundle: true, write: false, format: 'cjs', jsx: 'automatic', conditions: ['react-native'],
  external: ['react', 'react-native', 'react-native-svg', '../theme/theme-context'],
});
const colors = { toolTitle: 'tool', textSecondary: 'secondary', textMuted: 'muted', danger: 'danger' };
const modules = {
  react: { ...React, useContext: () => null, useRef: current => ({ current }), useEffect() {} },
  'react/jsx-runtime': runtime,
  'react-native': { Animated: { createAnimatedComponent: value => value, Value: class {
    interpolate({ outputRange }) { return outputRange; }
  } } },
  'react-native-svg': { __esModule: true, default: 'Svg', Svg: 'Svg', Path: 'Path', Rect: 'Rect', Circle: 'Circle', Line: 'Line', G: 'G' },
  '../theme/theme-context': { useTheme: () => ({ colors }) },
};
const module = { exports: {} };
vm.runInNewContext(bundle.outputFiles[0].text, { module, require: name => modules[name] });
const { Icon, ToolIcon, ModelGlyph, TasksIcon, MiBoTodosIcon, CloudAssetsIcon, ChevronIcon } = module.exports;
function render(element) {
  while (element && typeof element.type !== 'string') {
    const { type, props } = element;
    element = typeof type === 'function' ? type(props) : type.render(props, null);
  }
  return element;
}

test('ordinary icons resolve Lucide geometry, theme overrides and tool aliases', () => {
  const brain = render(Icon({ name: 'brain' }));
  assert.match(brain.props.className, /lucide-brain/);
  assert.equal(brain.props.stroke, 'tool');
  assert.equal(brain.props.width, 13);
  for (const [name, slug] of [['BASH','square-terminal'], ['task','bot'], ['mcp__a__b','plug'], ['learn','wrench'], ['grep','file-search-corner']]) {
    const { props } = render(ToolIcon({ name, color: 'custom', size: 19 }));
    assert.ok(props.className.includes('lucide-' + slug));
    assert.equal(props.stroke, 'custom');
    assert.equal(props.width, 19);
  }
  assert.equal(ToolIcon({ name: 'unknown' }), null);
});

test('MiBo task keeps the custom 1.5 robot inside the list, distinct from Lucide todos and bot', () => {
  const { props } = render(TasksIcon({}));
  assert.equal(props.strokeWidth, 2);
  const robot = props.children.find(node => node.type === 'G');
  assert.equal(robot.props.strokeWidth, 1.5);
  assert.equal(robot.props.children[0].props.d, 'M16.5 12V8.5H14');
  assert.match(render(MiBoTodosIcon({})).props.className, /lucide-list-todo/);
});

test('Tabler world and photo actions retain their distinct paths', () => {
  for (const [name, path] of [['web_search','M3.6 15h7.9'], ['web_fetch','M3.6 15h8.4'], ['describe_image','M21 15v6'], ['inline_image','M21 15v6']]) {
    const { props } = render(ToolIcon({ name }));
    assert.ok(props.children.some(node => node.props.d === path), name);
  }
});

test('Share2 animated groups use the same three nodes and two edges as the static button', () => {
  const still = render(ModelGlyph({}));
  assert.match(still.props.className, /lucide-share-2/);
  const [nodes, edges] = render(ModelGlyph({ animated: true })).props.children;
  assert.equal(nodes.length, 3);
  assert.equal(edges.props.children.length, 2);
  assert.equal(nodes.filter(node => node.props.children.props.fill === 'muted').length, 1);
  for (const node of nodes) {
    const { cx, cy } = node.props.children.props;
    assert.ok(still.props.children.some(item => item?.type === 'Circle' && Number(item.props.cx) === cx && Number(item.props.cy) === cy));
  }
});

test('Cloud Assets uses the supplied four-circle grid without changing stroke', () => {
  const { props } = render(CloudAssetsIcon({ size: 17, color: 'tab' }));
  assert.equal(props.viewBox, '0 0 24 24');
  assert.equal(props.strokeWidth, 2);
  assert.equal(props.stroke, 'tab');
  assert.deepEqual(Array.from(props.children, ({ props: { cx, cy, r } }) => [cx, cy, r]),
    [[17.5, 17.5, 3.5], [17.5, 6.5, 3.5], [6.5, 17.5, 3.5], [6.5, 6.5, 3.5]]);
});

test('group disclosures use Lucide right/down chevrons with standard stroke', () => {
  for (const direction of ['right', 'down']) {
    const { props } = render(ChevronIcon({ direction, size: 15, strokeWidth: 2 }));
    assert.ok(props.className.includes('lucide-chevron-' + direction));
    assert.equal(Number(props.strokeWidth), 2);
    assert.equal(props.width, 15);
  }
  assert.equal(Number(render(ChevronIcon({})).props.strokeWidth), 2.5);
});
