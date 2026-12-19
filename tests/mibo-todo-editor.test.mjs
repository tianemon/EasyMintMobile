import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as todos from '../src/mibo/todos.ts';

function load(path, deps) {
  const exports = {};
  const source = readFileSync(new URL(path, import.meta.url), 'utf8');
  const js = ts.transpileModule(source, {
    compilerOptions: { jsx:ts.JsxEmit.ReactJSX, module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022 },
  }).outputText;
  vm.runInNewContext(js,{ exports, require:name=>deps[name] ?? {} });
  return exports;
}

const flush = () => new Promise(resolve => setImmediate(resolve));
const jsx=(type,props)=>({type,...props});
const first={id:'todo1',text:'旧待办',completed:false,revision:1,createdAt:1,updatedAt:1};
function mount({ reduced=false, fail=false }={}) {
  const hooks=[], effects=[], animations=[], writes=[];
  let i=0, items=[first], problem=fail;
  const write = async (method,args) => {
    if(method==='list-todos') return items;
    writes.push(args[0]);
    if(problem){ problem=false; throw new Error('保存待办失败'); }
    const { text }=args[0];
    const made={id:'todo2',text,completed:false,revision:1,createdAt:2,updatedAt:2};
    items=[made,...items];
    return made;
  };
  const { MiBoTodos }=load('../src/screens/MiBoTodos.tsx',{
    react:{
      useState: (value) => {
        const slot=i++;
        if(!(slot in hooks)) hooks[slot]=value;
        return [hooks[slot], next => {hooks[slot]=typeof next==='function'?next(hooks[slot]):next;}];
      },
      useRef:current=>hooks[i++]??={current},
      useEffect:fn=>effects.push(fn),
      useCallback:fn=>fn,
    },
    'react/jsx-runtime':{jsx,jsxs:jsx},
    'react-native':{
      View:'view', ScrollView:'scroll', Pressable:'pressable', ActivityIndicator:'spinner',
      LayoutAnimation:{configureNext:config=>animations.push(config)}, Keyboard:{dismiss(){}},
      StyleSheet:{create:x=>x,hairlineWidth:1},
    },
    '../components/Typography':{Text:'text',TextInput:'input'},
    '../components/useReduceMotion':{useReduceMotion:()=>reduced},
    '../components/ui-copy':{uiCopy:x=>x},
    '../theme/theme-context':{useTheme:()=>({colors:{}}),useThemedStyles:factory=>factory({})},
    '../theme/tokens':{chatInset:16,fontSize:{base:16,sm:13},radius:{lg:8,full:9999},space:{s1:4,s2:8,s4:16}},
    '../mibo/todos':todos,
  });
  function* walk(node) {
    if(Array.isArray(node)){ for(const item of node)yield* walk(item); return; }
    if(node&&typeof node==='object'){yield node;yield* walk(node.children);}
  }
  function render() {
    i=0;
    return [...walk(MiBoTodos({rpc:write,phase:'connected',supported:true,revision:0}))];
  }
  render();
  effects.slice(0,2).forEach(fn=>fn());
  return {render,animations,writes};
}
const label=(nodes,value)=>nodes.find(node=>node.accessibilityLabel===value);
const input=(nodes)=>nodes.find(node=>node.type==='input');

test('todo entry defaults to the list; creation starts from the button beside the status tabs', async () => {
  const {render,animations,writes}=mount();
  await flush();
  let view=render();
  assert.equal(input(view), undefined);
  const row=view.find(n=>Array.isArray(n.children)&&n.children.some(child=>child?.accessibilityRole==='tablist'));
  assert.equal(row.children[1],label(view,'新建待办'));
  assert.equal(row.children[1].style({pressed:false})[0].minHeight,44);
  assert.equal(row.children[1].children.style.minHeight,28);
  label(view,'新建待办').onPress();
  view=render();
  assert.equal(input(view).accessibilityLabel,'新待办');
  assert.equal(input(view).autoFocus,true);
  assert.equal(animations.length,1);
  input(view).onChangeText(' 草稿 ');
  view=render();
  view.find(n=>n.type==='pressable'&&n.children?.children==='取消').onPress();
  assert.equal(input(render()),undefined);
  assert.deepEqual(writes,[]);
  label(render(),'编辑：旧待办').onPress();
  assert.equal(input(render()).value,'旧待办');
});

test('an unsuccessful save keeps the editor and draft; a confirmed save closes it',async()=>{
  const {render,animations,writes}=mount({fail:true,reduced:true});
  await flush();
  label(render(),'新建待办').onPress();
  input(render()).onChangeText(' 新待办内容 ');
  const submit=()=>render().find(n=>n.type==='pressable'&&n.children?.children==='添加').onPress();
  submit(); await flush();
  assert.equal(input(render()).value,' 新待办内容 ');
  submit(); await flush();
  assert.equal(input(render()),undefined);
  assert.equal(writes.length,2);
  assert.equal(writes[1].text,'新待办内容');
  assert.equal(animations.length,0);
});

test('the shared motion preference is queried once and a newer system event wins',async()=>{
  let settle, change, count=0, removals=0;
  const {useReduceMotion}=load('../src/components/useReduceMotion.ts',{
    react:{useSyncExternalStore:(subscribe,snapshot)=>({subscribe,snapshot})},
    'react-native':{AccessibilityInfo:{
      addEventListener:(_,listener)=>{change=listener;return {remove(){removals++;}};},
      isReduceMotionEnabled:()=>{count++;return new Promise(resolve=>{settle=resolve;});},
    }},
  });
  const {subscribe,snapshot}=useReduceMotion();
  const first=subscribe(()=>{}), second=subscribe(()=>{});
  assert.equal(snapshot(),true);
  assert.equal(count,1);
  change(false);
  settle(true);
  await flush();
  assert.equal(snapshot(),false);
  first();
  assert.equal(removals,0);
  second();
  assert.equal(removals,1);
  assert.equal(snapshot(),true);
});
