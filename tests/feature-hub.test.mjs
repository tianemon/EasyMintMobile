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
const registry=load('mibo/mibo-features.ts',Object.fromEntries(['notes','journal','ledger'].map(id=>[
  '../extensions/'+id+'/manifest', load('extensions/'+id+'/manifest.ts')
])));
function mount(){
  let slot=0, chats=0;
  const state=[], calls=[];
  const modules = {
    react:{useEffect:()=>{},useSyncExternalStore:(_,read)=>read(),useState:v=>{
      const k=slot++;if(!(k in state)) state[k]=v;return [state[k],value=>state[k]=value];
    }},
    'react/jsx-runtime':{jsx,jsxs:jsx},
    'react-native':{Pressable:'tile',Modal:'modal',Switch:'switch',ScrollView:'scroll',StyleSheet:{create:x=>x}, View:'view'},
    'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:25,bottom:12})},
    'lucide-react-native':{BookHeart:'book',NotebookPen:'note',Wallet:'wallet',FolderOpen:'folder',SlidersHorizontal:'manage'},
    '../components/Header':{Header:'header',HeaderAction:'action'},
    '../components/Typography':{Text:'text'},
    '../theme/theme-context':{useThemedStyles:f=>f({}),useTheme:()=>({colors:{}})},
    '../theme/tokens':{fontSize:{},space:{}},
    '../mibo/mibo-features':registry,'./MiBoPaper':{MiBoPaperModal:'editor'},
  };
  const {FeatureHubScreen}=load('screens/CloudAssetsScreen.tsx',modules);
  const mibo={active:{instanceId:'A'},view:{extensions:{...registry.featureDefaults}},hostStatus:{access:{manage:true}},
    rpcForPairing:async(pair,action,[change])=>{calls.push([pair,action,change]);return change.enabled;},
    refreshView:async()=>{const change=calls.at(-1)[2];mibo.view.extensions[change.id]=change.enabled;}};
  function render(){
    slot=0;const tree=FeatureHubScreen({bottomInset:51,mibo,onChat:()=>chats++});
    const nodes=descendants(tree);
    return {find:t=>nodes.find(n=>n.type===t),all:t=>nodes.filter(n=>n.type===t)};
  }
  return {render,mibo,calls,chats:()=>chats};
}
test('third tab has three square launchers, stays in hub on back and goes to chat only on request',()=>{
  const app=mount();
  const initial=app.render();
  assert.equal(initial.find('header').title,'功能');
  const library=initial.all('view').find(n=>n.accessibilityLabel==='资料库');
  assert.equal(library.accessibilityState.disabled,true);
  assert.equal(library.onPress,undefined);
  assert.equal(library.style.aspectRatio,1);
  assert.equal(initial.all('folder').length,1);
  assert.deepEqual(initial.all('tile').map(n=>n.accessibilityLabel),['笔记','手账','记账']);
  for(const [index,id] of ['notes','journal','ledger'].entries()){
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
  const app=mount();
  const manage=()=>app.render().find('header').right.onPress();
  manage();
  for(const i of [0,1,2]) {
    app.render().all('switch')[i].onValueChange(false);
    await new Promise(r=>setImmediate(r));
    assert.equal(app.calls.at(-1)[0],app.mibo.active);
    assert.equal(app.calls.at(-1)[1],'set-extension');
    assert.equal(app.render().all('tile').filter(n=>n.accessibilityLabel).length,2-i);
  }
  app.render().find('modal').onRequestClose();
  app.render().find('tile').onPress();
  assert.equal(app.render().all('switch').length,3);
  app.mibo.hostStatus.access.manage=false;
  assert(app.render().all('switch').every(s=>s.disabled));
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
