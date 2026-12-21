import test from 'node:test';
import assert from 'node:assert/strict';
import { lexMarkdown, splitStableBlocks } from '../src/components/markdown/parse.ts';
import { formulaSvg } from '../src/components/markdown/math-svg.ts';

function mathTokens(text) {
  const result=[];
  function walk(tokens) {
    for (const token of tokens) {
      if (/^(inline|display)Math$/.test(token.type)) result.push([token.type, token.tex]);
      if(token.tokens) walk(token.tokens);
    }
  }
  walk(lexMarkdown(text));
  return result;
}
test('four TeX delimiters work beside Chinese and inside Markdown styles; code/price/escaped delimiters stay literal',()=>{
  assert.deepEqual(mathTokens(String.raw`先 **$x_1$**，再 \(a+b\)。

$$\frac{1}{2}$$

\[
\sqrt{4}
\]`), [['inlineMath','x_1'],['inlineMath','a+b'],['displayMath',String.raw`\frac{1}{2}`],['displayMath',String.raw`\sqrt{4}`]]);
  for(const text of ['$5 到 $10，$3-$9', '`$x+y$`','~~~tex\n$x+y$\n~~~',String.raw`\$5，尚未结束 $$x^2`])
    assert.deepEqual(mathTokens(text),[]);
  const block='$$\na+b\n\n+c\n$$\n';assert.deepEqual(splitStableBlocks(block),[block]);
  assert.deepEqual(splitStableBlocks('history\n\n'+block+'\nnext\n'),['history\n\n',block+'\n','next\n']);
});
test('native offline SVG really draws fractions, roots, superscripts and matrices; invalid and privileged TeX stay literal',()=>{
  for(const source of [String.raw`\frac{1}{2}`,String.raw`\sqrt{x^2+1}`,String.raw`\begin{pmatrix}1&2\\3&4\end{pmatrix}`]){
    const shape=formulaSvg(source,true);
    assert.ok(shape?.emWidth>0 && shape.emHeight>0);
    assert.match(shape.xml,/<path /);
    assert.doesNotMatch(shape.xml,/<image\b|<a\b|href=/);
  }
  for(const source of [String.raw`\href{https://example.invalid}{x}`,String.raw`\style{color:red}{x}`,
    String.raw`\require{html}`,String.raw`\includegraphics{relative.png}`,String.raw`\htmlStyle{color:red}{x}`,String.raw`\wat{x}`, 'a'.repeat(8193)])
    assert.equal(formulaSvg(source,false),null,source.slice(0,80));
  formulaSvg(String.raw`\DeclareMathOperator{\zzself}{abc}\zzself`,true);
  assert.equal(formulaSvg(String.raw`\zzself`,false),null);
});

// Run the real Markdown, inline and formula components; stub only the native views
// and hooks, so this tests the content sent to native SVG, not a regexp on TSX.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as parser from '../src/components/markdown/parse.ts';
const metrics={lightColors:{textPrimary:'ink',userBubbleText:'user-ink',miboUserBubbleText:'mibo-ink'},
  chatParagraph:{fontSize:14,lineHeight:22},miboChatParagraph:{fontSize:15,lineHeight:23},
  fontSize:{base:15,caption:12,body:14},space:{s1:4,s2:8,s3:12,s4:16},radius:{lg:8}};

function markdownTree(props) {
  const loaded = {}, jsx = (type, props) => ({type, props});
  const colors = metrics.lightColors;
  const deps = {
    react: { memo:f=>f, useMemo:f=>f(), useState:x=>[x,()=>{}], useCallback:f=>f,
      useContext:ctx=>ctx.value, createContext:value=>({value,Provider:'ink'}) },
    'react/jsx-runtime':{jsx,jsxs:jsx,Fragment:'fragment'},
    'react-native':{Platform:{OS:'android',select:obj=>obj.android}, StyleSheet:{create:o=>o,hairlineWidth:1},
      View:'view', ScrollView:'scroll', useWindowDimensions:()=>({width:390,fontScale:1})},
    'react-native-svg':{SvgXml:'native-svg'}, '../Typography':{Text:'text'},
    '../../theme/tokens':metrics, '../../theme/theme-context':{useTheme:()=>({colors}),useThemedStyles:make=>make(colors)},
    './CodeBlock':{CodeBlock:'code'}, './parse':parser, './math-svg':{formulaSvg},
  };
  function load(id) {
    if(deps[id]) return deps[id];
    if(loaded[id]) return loaded[id];
    const exports = loaded[id] = {};
    const src = readFileSync(new URL('../src/components/markdown/'+id+'.tsx',import.meta.url),'utf8');
    const js=ts.transpileModule(src,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,
      module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    vm.runInNewContext(js,{exports, require:load});
    return exports;
  }
  function flatten(x) {
    if(x==null||x===false) return [];
    if(Array.isArray(x)) return x.flatMap(flatten);
    if(typeof x!=='object') return [x];
    if(typeof x.type==='function') return flatten(x.type(x.props));
    if(x.type==='ink') load('./Formula').UserInk.value = x.props.value;
    return [x,...flatten(x.props?.children)];
  }
  return flatten(load('./MarkdownView').MarkdownView(props));
}
test('Mint/MiBo Markdown variants render native SVG for either role, with source kept literal inside code',()=>{
  for(const variant of [undefined,'mibo']) for(const user of [false,true]){
    const nodes=markdownTree({text:'**公式** $x^2$，`$cost$`\n\n$$\\frac{1}{2}$$',variant,user,fadeTail:true});
    const pictures=nodes.filter(x=>x?.type==='native-svg');
    assert.equal(pictures.length,2);
    assert.ok(pictures.every(x=>x.props.xml.includes('<path')));
    assert.ok(pictures.every(x=>x.props.color===(user?(variant?metrics.lightColors.miboUserBubbleText:metrics.lightColors.userBubbleText):metrics.lightColors.textPrimary)));
    assert.ok(nodes.includes('$cost$'));
  }
});
