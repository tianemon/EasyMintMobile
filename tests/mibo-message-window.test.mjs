import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import ts from 'typescript';

function renderModule(name, state, extra = {}) {
  const src = readFileSync(new URL('../src/components/markdown/'+name+'.tsx', import.meta.url), 'utf8');
  const jsx = (type, props) => ({ type, props });
  const deps = {
    react: { createContext: () => ({ Provider: 'provider' }), useState: () => [state.value, v => state.value = v],
      memo: fn => fn, useMemo: fn => fn(), useRef: () => ({}), useCallback: fn => fn, useContext: () => state.mibo, useEffect() {} },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { ScrollView:'scroll', View:'view', useWindowDimensions: () => state,
      StyleSheet: { create: s => s }, Platform: { select: () => 'mono' } },
    '../../theme/tokens': { miboChatParagraph:{lineHeight:23}, space:{s2:8}, fontSize:{}, radius:{} },
    '../../theme/theme-context': { useThemedStyles: fn => fn({}) },
    '../Typography': { Text:'text' }, ...extra,
  };
  const exports = {};
  vm.runInNewContext(ts.transpileModule(src, {compilerOptions: {module:ts.ModuleKind.CommonJS,
    target:ts.ScriptTarget.ES2022, jsx:ts.JsxEmit.ReactJSX}}).outputText,{ exports, require: id=>deps[id] });
  return exports;
}

test('wrapped MiBo content scrolls only after twenty lines, keeping width and full text through resize', () => {
  const state = { width:390,fontScale:1 };
  const {MessageWindow} = renderModule('MessageWindow',state);
  const children = '内容'.repeat(400);
  const render = () => MessageWindow({ children });
  const layout = height => render().props.onLayout({nativeEvent:{layout:{width:261,height}}});
  layout(460);
  assert.equal(render().type,'view');
  layout(483);
  assert.equal(render().type,'scroll');
  assert.equal(render().props.showsVerticalScrollIndicator,false);
  assert.equal(render().props.style.maxHeight,460);
  assert.equal(render().props.style.width,261);
  assert.equal(render().props.children.props.children.props.children,children);
  state.width = 760;
  assert.equal(render().type,'view');
  state.fontScale = 1.5;
  layout(760);
  assert.equal(render().props.style.maxHeight,690);
});

test('only embedded MiBo code over twenty lines adds vertical scrolling while preserving horizontal scrolling', () => {
  const state = { mibo:true, fontScale:1 };
  const { CodeBlock } = renderModule('CodeBlock',state,{'./MessageWindow':{visibleLines:20}});
  const code = n => CodeBlock({language:'Markdown',code:Array(n).fill('line').join('\n')}).props.children.at(-1);
  assert.equal(code(20).props.horizontal,true);
  const long = code(21);
  assert.equal(long.type,'scroll');
  assert.equal(long.props.showsVerticalScrollIndicator,false);
  assert.equal(long.props.style[1].maxHeight,356);
  assert.equal(long.props.children.props.horizontal,true);
  assert.equal(long.props.children.props.children.props.children.split('\n').length,21);
  state.mibo=false;
  assert.equal(code(21).props.horizontal,true);
});

test('long prose cannot swallow later Markdown blocks in a MiBo bubble', async () => {
  const parser = await import('../src/components/markdown/parse.ts');
  const state = {mibo:true};
  const { MarkdownView } = renderModule('MarkdownView', state, {
    './MessageWindow':{MessageWindow:'window',MiBoBody:{}},
    './CodeBlock':{CodeBlock:'code'},
    './Formula':{UserInk:{Provider:'ink'}},
    './inline':{InlineTokens:'inline'},
    './parse':parser,
    '../../theme/tokens':{chatParagraph:{fontSize:14,lineHeight:22},miboChatParagraph:{fontSize:15,lineHeight:23},
      fontSize:{},space:{s1:4,s2:8,s3:12},radius:{}},
    '../../theme/theme-context':{useTheme:()=>({colors:{}}),useThemedStyles:fn=>fn({})},
  });
  const text = ['正文\n'.repeat(35), '第二段', '~~~md\n'+'A\n'.repeat(30)+'~~~', '说明',
    '> 引用', '后文', '~~~js\nB\n~~~', '结尾'].join('\n\n');
  const flow = node => Array.isArray(node) ? node.flatMap(flow)
    : typeof node?.type === 'function' ? flow(node.type(node.props))
    : ['code','window'].includes(node?.type) ? [node] : node?.props ? flow(node.props.children) : [];
  for (const user of [false,true]) {
    const sections = flow(MarkdownView({variant:'mibo',user,text}));
    assert.deepEqual(Array.from(sections,n=>n.type),['window','code','window','window','window','code','window']);
    assert.equal(sections[0].props.children.length,2);
    assert.equal(sections[1].props.code.split('\n').length,30);
    assert.equal(sections[5].props.code,'B');
  }
});
