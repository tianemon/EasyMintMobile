// Render the real project TurnRow/ProcessSummary against lightweight native primitives.
// No MiBo, Metro, Android device, or network is needed for these presentation regressions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as turns from '../src/session/turns.ts';
import { describeProcessItem } from '../src/session/tools.ts';

const code = ts.transpileModule(
  readFileSync(new URL('../src/components/TurnView.tsx', import.meta.url), 'utf8'),
  { compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } },
).outputText;
const jsx = (type, props, key) => ({ type, props, key });
function harness() {
  const state = new Map();
  let component;
  let hookIndex;
  const modules = {
    react: {
      memo: (fn) => fn, useEffect() {},
      useState(initial) {
        const slot = `${component}:${hookIndex++}`;
        if (!state.has(slot)) state.set(slot, typeof initial === 'function' ? initial() : initial);
        return [state.get(slot), (update) => state.set(slot, typeof update === "function" ? update(state.get(slot)) : update)];
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Platform: { select() {} }, Image: 'Image', Pressable: 'Pressable', ScrollView: 'ScrollView', View: 'View', StyleSheet: { create: (value) => value } },
    './Typography': { Text: 'Text' },
    '../session/messages': {},
    '../session/tools': { describeProcessItem },
    '../session/turns': turns,
    '../theme/tokens': { fontSize: { detail: 13 }, radius: {}, space: {} },
    '../theme/theme-context': { useThemedStyles: (factory) => factory({}) },
    './icons': { ChevronIcon: 'Chevron', SpinIcon: 'Spin', ToolIcon: 'ToolIcon', iconSize: {} },
    './markdown/MarkdownView': { MarkdownView: 'MarkdownView' },
    './ToolCard': { ToolCard: 'ToolCard' },
    './ProjectCards': { ProjectCards: 'ProjectCards' },
    './GeneratedImages': { GeneratedImages: () => null },
  };
  const exports = {};
  vm.runInNewContext(code, { exports, require: (name) => modules[name] });
  function collect(node) {
    if (Array.isArray(node)) return node.flatMap(collect);
    if (node == null || typeof node === 'boolean') return [];
    if (typeof node !== 'object') return [node];
    if (typeof node.type === 'function') {
      component = node.key ?? node.type.name;
      hookIndex = 0;
      return collect(node.type(node.props));
    }
    return [node, ...collect(node.props.children)];
  }
  return (turn) => collect(jsx(exports.TurnRow, { turn, onInnerScrollGesture() {} }, turn.key));
}

const reasoning = 'private project reasoning';
const knowledge = { kind: 'thinking', text: reasoning };
const prose = { kind: 'text', text: '可见的回复' };
const view = (blocks, stopReason, running = false) => turns.buildRows(
  [{ id: 'a', role: 'assistant', blocks, ...(stopReason ? { stopReason } : {}), streaming: running }],
  running, describeProcessItem,
)[0].turn;
const buttons = (rendered) => rendered.filter((node) => node.type === 'Pressable');
const visibleProse = (rendered) => rendered.find((node) => node.type === 'MarkdownView')?.props.text;

test('historical aborted reasoning-only turns expose a closed process disclosure, not reasoning', () => {
  const render = harness();
  const turn = view([knowledge], 'aborted');
  const initial = render(turn);
  assert.equal(buttons(initial)[0].props.accessibilityState.expanded, false);
  assert.ok(initial.includes('思考过程'));
  assert.ok(!initial.includes(reasoning));
  buttons(initial)[0].props.onPress();
  assert.ok(render(turn).includes(reasoning));
});

test('live user interruption leaves untagged assistant prose visible and reasoning folded, even before stopReason arrives', () => {
  const render = harness();
  const before = view([knowledge, prose], undefined, true);
  const initial = render(before);
  assert.ok(!initial.includes(reasoning));
  for (const reason of [undefined, 'aborted']) {
    const settled = view([knowledge, prose], reason);
    assert.equal(before.pieces[0].key, settled.pieces[0].key);
    const after = render(settled);
    assert.equal(buttons(after)[0].props.accessibilityState.expanded, false);
    assert.ok(!after.includes(reasoning));
    assert.equal(visibleProse(after), prose.text);
  }
});

test('an interrupted turn with a tagged final answer keeps that answer visible outside its closed transcript', () => {
  const render = harness();
  const turn = view([knowledge, { ...prose, phase: 'final_answer' }], 'aborted');
  const output = render(turn);
  assert.equal(turns.turnMode(turn), 'folded');
  assert.ok(!output.includes(reasoning));
  assert.equal(visibleProse(output), prose.text);
  buttons(output)[0].props.onPress();
  assert.ok(!render(turn).includes(reasoning));
  buttons(render(turn))[1].props.onPress();
  assert.ok(render(turn).includes(reasoning));
});

test('同一条中断摘要同时显示四张输入图与思考，正文保持折叠', ()=>{
  const images=Array.from({length:4},(_,i)=>({id:String(i),name:`test-${i}`,kind:'image',mimeType:'image/png',data:'YWJj'}));
  const row=turns.buildRows([
    {id:'aa',role:'assistant',blocks:[knowledge],stopReason:'aborted'},
    {id:'u-img',role:'user',text:'看图',attachments:images},
  ],false,describeProcessItem)[0].turn;
  const render=harness();
  const nodes=render(row);
  assert.ok(nodes.includes('查看图片 · 4 张、思考过程'));
  assert.ok(!nodes.includes(reasoning));
  assert.equal(buttons(nodes).length, 1);
  const toggle = (index) => buttons(render(row))[index].props.onPress();
  const previewCount = () => render(row).filter((node) => node.type === 'Image').length;
  toggle(0);
  const opened = render(row);
  assert.deepEqual(buttons(opened).map((button) => button.props.accessibilityState.expanded), [true, false, false]);
  assert.ok(opened.includes('查看图片 · 4 张') && opened.includes('思考过程'));
  assert.equal(previewCount(), 0);
  assert.ok(!opened.includes(reasoning));

  toggle(1);
  assert.equal(previewCount(), 4);
  assert.ok(!render(row).includes(reasoning));
  toggle(1);
  toggle(2);
  assert.equal(previewCount(), 0);
  assert.ok(render(row).includes(reasoning));

  toggle(0);
  assert.ok(!render(row).includes(reasoning));
  toggle(0);
  assert.deepEqual(buttons(render(row)).map((button) => button.props.accessibilityState.expanded), [true, false, true]);
});

test('historical completed replies reuse the same closed process disclosure for old and recent turns', () => {
  const firstThought = 'older historical thought';
  const secondThought = 'later historical thought';
  const image = { id: 'photo', name: 'photo.png', kind: 'image', mimeType: 'image/png', data: 'YWJj' };
  const reply = (id, thought) => ({
    id, role: 'assistant', durationMs: 3000, stopReason: 'stop',
    blocks: [{ kind: 'thinking', text: thought }, { ...prose, phase: 'final_answer' }],
  });
  const rows = turns.buildRows([
    reply('a-new', secondThought),
    { id: 'u-new', role: 'user', text: '继续' },
    reply('a-old', firstThought),
    { id: 'u-old', role: 'user', text: '看看', attachments: [image] },
  ], false, describeProcessItem).filter((row) => row.turn).map((row) => row.turn);
  const [recent, older] = rows;
  assert.equal(rows.length, 2);
  assert.equal(turns.turnMode(older), 'folded');
  assert.equal(turns.turnMode(recent), 'folded');
  const render = harness();
  const tap = (row, index) => buttons(render(row))[index].props.onPress();
  const previews = (row) => render(row).filter((node) => node.type === 'Image').length;

  tap(older, 0);
  assert.ok(render(older).includes('查看图片 · 1 张、思考过程'));
  assert.ok(!render(older).includes(firstThought));
  assert.equal(previews(older), 0);
  tap(older, 1);
  assert.equal(buttons(render(older)).length, 4);
  assert.ok(!render(older).includes(firstThought));
  tap(older, 2);
  assert.equal(previews(older), 1);
  assert.ok(!render(older).includes(firstThought));
  tap(older, 2);
  tap(older, 3);
  assert.ok(render(older).includes(firstThought));
  assert.equal(previews(older), 0);
  tap(older, 3);
  assert.ok(!render(older).includes(firstThought));
  assert.equal(visibleProse(render(older)), prose.text);

  assert.equal(buttons(render(recent)).length, 1);
  tap(recent, 0);
  assert.ok(render(recent).includes('思考过程'));
  assert.ok(!render(recent).includes(secondThought));
  tap(recent, 1);
  assert.ok(render(recent).includes(secondThought));
  tap(recent, 1);
  assert.ok(!render(recent).includes(secondThought));
});

test('a stored project card is reachable without opening the folded process', () => {
  const turn = view([{kind:'tool',id:'card',name:'render_ui',state:'done',output:'{}'}, {...prose,phase:'final_answer'}],'stop');
  const cards = harness()(turn).filter(node => node.type === 'ProjectCards');
  assert.equal(cards.length,1);
  assert.equal(cards[0].props.turn,turn);
});
