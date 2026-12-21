import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const jsx=(type,props,key)=>({type,...props,key});
const children=node=>Array.isArray(node)?node.flatMap(children):
  node&&typeof node==='object'?[node,...children(node.children)]:[];
function mount(card, rpc) {
  let index=0;
  const slots=[];
  const deps={
    react:{useEffect:(effect,dependencies)=>{
      const prev=slots[index];slots[index++]=dependencies;
      if(!prev||prev.some((v,i)=>v!==dependencies[i]))effect();
    },useRef:current=>slots[index++]??={current},useState:initial=>{
      const i=index++;
      if(!(i in slots))slots[i]=initial;
      return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value;}];
    }},
    'react/jsx-runtime':{jsx,jsxs:jsx},
    'react-native':{ActivityIndicator:'loading',Pressable:'button',StyleSheet:{create:o=>o},View:'view'},
    '../components/Typography':{Text:'text'},
    '../components/markdown/MarkdownView':{MarkdownView:'markdown'},
    '../components/icons':{ChevronIcon:'chevron'},
    'lucide-react-native':{ChevronUp:'up',Phone:'phone'},
    '../theme/theme-context':{useTheme:()=>({colors:{}}),useThemedStyles:fn=>fn({})},
    '../theme/tokens':{space:{s1:4,s2:8,s3:12},radius:{lg:12},fontSize:{caption:12,base:14}},
    '../mibo/voice-transcript':{formatVoiceTranscript:lines=>lines.map(x=>x.text).join(' ')},
  };
  const src=readFileSync(new URL('../src/screens/MiBoChatVoiceCard.tsx',import.meta.url),'utf8');
  const js=ts.transpileModule(src,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const exports={};
  vm.runInNewContext(js,{exports,require:key=>deps[key]});
  return ()=>{
    index=0;
    const root=exports.MiBoChatVoiceCard({card,rpc});
    const nodes=children(root);
    return {
      cardStyle:Object.assign({},...root.children.style.filter(Boolean)),
      buttons:nodes.filter(x=>x.type==='button'),
      text:nodes.filter(x=>x.type==='text'||x.type==='markdown').map(x=>x.type==='markdown'?x.text:x.children),
      busy:nodes.some(x=>x.type==='loading'),
    };
  };
}
const sample={id:'voice-1',started:1000,endedAt:2000,summary:'通话摘要',count:3,complete:true};

test('compact voice card loads lazily and can close from either end without losing its transcript',async()=>{
  const requests=[];
  const render=mount(sample,async (...args)=>{
    requests.push(args);
    return {fragments:[{text:'完整原话'}],queryResults:[{text:'实际答复'}]};
  });
  let closed=render();
  assert.equal(closed.cardStyle.width,undefined);
  assert.equal(closed.cardStyle.maxWidth,'76%');
  assert.equal(closed.buttons.length,1);
  assert.equal(closed.buttons[0].accessibilityState.expanded,false);
  assert.ok(closed.text.includes('通话摘要'));
  assert.equal(requests.length,0);
  closed.buttons[0].onPress();
  await new Promise(resolve=>setImmediate(resolve));
  const expanded=render();
  assert.equal(expanded.cardStyle.width,'88%');
  assert.equal(expanded.buttons[0].accessibilityState.expanded,true);
  assert.ok(expanded.text.includes('完整原话')&&expanded.text.includes('实际答复'));
  assert.equal(expanded.text.at(-1),'收起转写');
  assert.equal(expanded.buttons.at(-1).accessibilityLabel,'收起完整转写');
  assert.equal(expanded.buttons.at(-1).style[1].minHeight,44);
  expanded.buttons.at(-1).onPress();
  closed=render();
  assert.ok(!closed.text.includes('完整原话'));
  assert.equal(closed.buttons.length,1);
  closed.buttons[0].onPress();
  assert.ok(render().text.includes('实际答复'));
  render().buttons[0].onPress();
  assert.equal(render().buttons[0].accessibilityState.expanded,false);
  assert.equal(JSON.stringify(requests),JSON.stringify([['voice-alpha-history',[{kind:'detail',id:sample.id}]]]));
});

test('a silent call stays compact with no expandable controls or extra read',()=>{
  const render=mount({...sample,count:0,summary:''},()=>assert.fail());
  const card=render();
  assert.equal(card.cardStyle.maxWidth,'76%');
  assert.equal(card.buttons.length,0);
  assert.ok(card.text.includes('通话结束'));
});

test('private result is already visible on the ended call, replaced by the full original on expand',async()=>{
  let reads=0;
  const render=mount({...sample,queryPreview:'原文预览…'},async()=>{reads++;return {fragments:[{text:'讲话'}],queryResults:[{text:'原文预览完整版'}]};});
  const closed=render();
  assert.equal(reads,0);
  assert.ok(closed.text.includes('原文预览…'));
  closed.buttons[0].onPress();
  await new Promise(resolve=>setImmediate(resolve));
  const expanded=render();
  assert.equal(reads,1);
  assert.deepEqual(expanded.text.filter(s=>s.startsWith('原文预览')),['原文预览完整版']);
});
