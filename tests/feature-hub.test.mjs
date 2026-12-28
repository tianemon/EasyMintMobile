import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props) => ({type, ...props});
const descendants = tree => Array.isArray(tree) ? tree.flatMap(descendants)
  : tree && typeof tree === 'object' ? [tree, ...descendants(tree.children)] : [];
function load(file, modules={}) {
  const {outputText}=ts.transpileModule(readFileSync(new URL('../src/'+file,import.meta.url),'utf8'),{
    compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}
  });
  const exports={};
  vm.runInNewContext(outputText,{exports,require:n=>modules[n]});
  return exports;
}
const registry=load('mibo/mibo-features.ts',Object.fromEntries(['notes','journal','ledger','library'].map(id=>[
  '../extensions/'+id+'/manifest', load('extensions/'+id+'/manifest.ts')
])));
function mount(extensions=registry.featureDefaults){
  let slot=0, chats=0;
  const state=[], calls=[];
  const modules = {
    react:{useEffect:()=>{},useSyncExternalStore:(_,read)=>read(),useState:v=>{
      const k=slot++;if(!(k in state)) state[k]=v;return [state[k],value=>state[k]=value];
    }},
    'react/jsx-runtime':{jsx,jsxs:jsx},
    '../components/NeutralSwitch': { NeutralSwitch: 'switch' },
    'react-native':{Pressable:'tile',Modal:'modal',ScrollView:'scroll',StyleSheet:{create:x=>x}, View:'view'},
    'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:25,bottom:12})},
    'lucide-react-native':{BookHeart:'book',NotebookPen:'note',Wallet:'wallet',FolderOpen:'folder',SlidersHorizontal:'manage'},
    '../components/Header':{FloatingHeader:'header',HeaderAction:'action',HEADER_HEIGHT:44},
    '../components/Typography':{Text:'text'},
    '../theme/theme-context':{useThemedStyles:f=>f({}),useTheme:()=>({colors:{}})},
    '../theme/tokens':{fontSize:{},space:{},radius:{}},
    './MiBoPlugins':{MiBoPlugins:'manager'},
    '../mibo/settings-edit':load('mibo/settings-edit.ts'),
    './MiBoPackageHost':{usePackages:()=>({directory:appDirectory(),rpc:mibo.packageRpc}),usePackageSlot:()=>mibo.entries??[],PackageIconView:'plugin-icon'},
    '../mibo/mibo-features':registry,'./MiBoPaper':{MiBoPaperModal:'editor'},
  };
  const {FeatureHubScreen}=load('screens/CloudAssetsScreen.tsx',modules);
  function appDirectory(){return mibo.directory}
  const mibo={active:{instanceId:'A'},view:{extensions:{...extensions}},hostStatus:{instanceId:'A',access:{manage:true}},
    rpcForPairing:async(pair,action,[change])=>{calls.push([pair,action,change]);return change.enabled;},
    refreshView:async()=>{const change=calls.at(-1)[2];mibo.view.extensions[change.id]=change.enabled;}};
  function render(){
    slot=0;const tree=FeatureHubScreen({bottomInset:51,mibo,onChat:()=>chats++});
    const nodes=descendants(tree);
    const manager=nodes.find(n=>n.type==='manager');
    if (manager) {
      const section=manager.features('', false);
      nodes.push(...descendants(section.type(section)));
    }
    return {find:t=>nodes.find(n=>n.type===t),all:t=>nodes.filter(n=>n.type===t)};
  }
  return {render,mibo,calls,chats:()=>chats};
}
const allFeatures = {notes:true,journal:true,ledger:true,library:true};
test('notes and the library start enabled and optional features can be added independently',async()=>{
  const app=mount();
  const visible=()=>app.render().all('tile').map(n=>n.accessibilityLabel);
  assert.deepEqual(visible(),['笔记','资料库','定时任务']);
  app.render().find('header').right.onPress();
  assert.equal(app.render().find('manager').id,'A');
  assert.equal(app.render().find('header').right.label,'插件管理');
  for (const index of [2,1]) {
    app.render().all('switch')[index].onValueChange(true);
    await new Promise(r=>setImmediate(r));
    assert.equal(visible().length,3+app.calls.length);
  }
  assert.deepEqual(visible(),['笔记','手账','记账','资料库','定时任务']);
});
test('third tab includes schedules and enabled launchers, stays in hub on back and goes to chat only on request',()=>{
  const app=mount(allFeatures);
  const initial=app.render();
  assert.equal(initial.find('header').title,'功能');
  assert.equal(initial.all('folder').length,1);
  assert.deepEqual(initial.all('tile').map(n=>n.accessibilityLabel),['笔记','手账','记账','资料库','定时任务']);
  for(const [index,id] of ['notes','journal','ledger','library','schedule'].entries()){
    const tile=app.render().all('tile')[index];
    assert.equal(tile.style({pressed:false})[0].aspectRatio,1);
    tile.onPress();
    const modal=app.render().find('editor');
    assert.equal(modal.section,id);
    modal.close();
    assert.equal(app.render().find('editor'),undefined);
  }
  assert.equal(app.chats(),0);
  app.render().find('tile').onPress();
  app.render().find('editor').onChat();
  assert.equal(app.chats(),1);
});
test('turning off all retains management, disabling one leaves the other available',async()=>{
  const app=mount(allFeatures);
  const manage=()=>app.render().find('header').right.onPress();
  manage();
  for(const i of [0,1,2,3]) {
    app.render().all('switch')[i].onValueChange(false);
    await new Promise(r=>setImmediate(r));
    assert.equal(app.calls.at(-1)[0],app.mibo.active);
    assert.equal(app.calls.at(-1)[1],'set-extension');
    assert.equal(app.render().all('tile').filter(n=>n.accessibilityLabel).length,4-i);
  }
  app.render().find('manager').onClose();
  app.render().find('header').right.onPress();
  assert.equal(app.render().all('switch').length,4);
  app.mibo.hostStatus.access.manage=false;
  assert.equal(app.render().find('manager'),undefined);
  assert.equal(app.render().find('header').right,undefined);
  app.mibo.hostStatus.access.manage=true;
  app.render().all('switch')[1].onValueChange(true);
  await new Promise(r=>setImmediate(r));
  assert.equal(app.render().find('tile').accessibilityLabel,'手账');
});
test('unpaired access leads to MiBo without exposing a previous library',()=>{
  const app=mount();app.mibo.active=undefined;
  app.render().find('tile').onPress();
  assert.equal(app.chats(),1);assert.equal(app.render().find('editor'),undefined);
});
test("two newly installed pages share the native grid without taking over built-in switches",()=>{
 const app=mount(),seen=[]
 app.mibo.entries=["清单整理","单位换算"].map(title=>({key:title,title,icon:"Blocks",run:()=>seen.push(title)}))
 const items=app.render().all("tile").filter(t=>t.accessibilityLabel)
 assert.deepEqual(items.slice(-2).map(i=>i.accessibilityLabel),["清单整理","单位换算"])
 items.at(-1).onPress()
 assert.deepEqual(seen,["单位换算"])
 assert.equal(app.calls.length,0)
 app.mibo.entries=[]
 assert.deepEqual(app.render().all("tile").map(t=>t.accessibilityLabel),["笔记","资料库","定时任务"])
})
test("a shipped package is managed by its feature switch and never impersonates a single native tool",async()=>{
 const app=mount(),requests=[]
 const shipped={id:"sample",builtin:true,title:"功能扩展",revision:12,enabled:true,installId:"stable",placements:[]}
 app.mibo.directory={items:[shipped,{...shipped,id:"helper",builtin:false}]}
 app.mibo.packageRpc=async q=>{requests.push(q);return {enabled:q.request.enabled}}
 app.mibo.refreshView=async()=>{}
 app.render().find("header").right.onPress()
 const switches=app.render().all("switch")
 assert.equal(switches.length,5)
 assert.equal(switches.at(-1).accessibilityLabel,"功能扩展")
 switches.at(-1).onValueChange(false)
 await new Promise(r=>setImmediate(r))
 assert.deepEqual(JSON.parse(JSON.stringify(requests)),[{action:"admin",request:{action:"configure",id:"sample",revision:12,enabled:false}}])
 assert.equal(app.calls.length,0)
})
