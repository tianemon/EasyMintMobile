import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const jsx = (type, props, key) => ({ type, ...props, key });
const children = node => Array.isArray(node) ? node.flatMap(children)
  : node && typeof node === 'object' ? [node, ...children(node.children)] : [];
function mount(reduced = false) {
  const slots = [], motions = [], pending = [];
  let i = 0, back, reads = 0, dirty;
  const effect = (run, deps) => {
    const index = i++, old = slots[index];
    if (!old || deps.some((value, k) => value !== old.deps[k])) {
      pending.push(() => { old?.cleanup?.(); slots[index] = { deps, cleanup:run() }; });
    }
  };
  const rn = {
    Animated:{ View:'animated', Value:class {
      setValue(v) { this.value = v; }
      interpolate(args) { return args; }
    }, timing:(_, config) => ({
      start:done => motions.push({ ...config, finish:() => done({finished:true}) }), stop() {},
    })},
    Easing:{ out:x => x, in:x => x }, StyleSheet:{ create:x=>x },
    Platform:{OS:'android'}, Keyboard:{dismiss(){}}, AppState:{ addEventListener:()=>({ remove(){} }) },
  };
  const deps = {
    react:{ memo:f=>f, useMemo:f=>f(), useCallback:f=>f, useLayoutEffect:effect, useEffect:effect,
      useRef:current=>slots[i++]??={current},
      useState:v=>{
        const index=i++;
        if (!(index in slots)) slots[index]=typeof v==='function'?v():v;
        return [slots[index],value=>{ if(value!==slots[index]) dirty=true; slots[index]=value; }];
      } },
    'react/jsx-runtime':{jsx, jsxs:jsx}, 'react-native':rn,
    'react-native-safe-area-context':{ useSafeAreaInsets:()=>({top:24,bottom:0}) },
    '../components/Header':{ HeaderAction:'action', HEADER_HEIGHT:44 },
    '../components/MiBoComposer':{ MiBoComposer:'composer' },
    '../components/useReduceMotion':{ useReduceMotion:()=>reduced },
    '../components/useTransientNotice':{ useTransientNotice:()=>['',()=>{}] },
    '../theme/tokens':{darkColors:{}}, '../theme/theme-context':{ useThemedStyles:()=>({}), useTheme:()=>({colors:{}}) },
    '../mibo/MiBoLiveCall':{ MiBoLiveCall:'call' }, '../mibo/chat-outbox':{miboChatActivity:()=>({})},
    '../mibo/useChatVoiceCards':{ useChatVoiceCards:()=>[] }, '../mibo/delivery-card':{ singleFlight:()=>()=>{} },
    '../hooks/useChatDock':{ chatImePlane:(_, children)=>children, useChatDock:()=>({}) }, '../voice/dictation-send':{ dictationComposer:()=>({cancel(){}}) },
    './MiBoTasks':{ MiBoTasks:'tasks' }, './MiBoTodos':{ MiBoTodos:'todos' }, './MiBoChat':{ MiBoChat:'chat' },
    './MiBoPaper':{ MiBoMore:'more', MiBoPaper:'paper' },
  };
  function load(file) {
    const source=readFileSync(new URL('../src/screens/'+file,import.meta.url),'utf8');
    const js=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const exports={};
    vm.runInNewContext(js,{exports,require:name=>deps[name]??{}});
    return exports;
  }
  deps['../components/panelMotion']=load('../components/panelMotion.ts');
  deps['../voice/use-dictation-selection']=load('../voice/use-dictation-selection.ts');
  deps['./useMiBoPanel']=load('useMiBoPanel.ts');
  const {MiBoScreen}=load('MiBoScreen.tsx');
  const mibo={active:{instanceId:'one'}, view:{profile:{}}, messages:[], phase:'connected', watchThrows(){}, markRead(){reads++;}};
  const props={mibo, draft:'未发送', registerBack:cb=>{back=cb;}, bottomInset:56};
  function render() {
    let nodes;
    do {
      dirty=false;
      i=0;
      const body=MiBoScreen(props).children;
      nodes=children(body.type(body));
      pending.splice(0).forEach(f=>f());
    } while(dirty);
    const find=type=>nodes.find(n=>n.type===type);
    const header=find('call').render();
    const panel=nodes.find(n=>n.type==='animated'&&n.style?.[2]?.transformOrigin);
    return { find, panel, more:children(header.right).find(n=>n.type==='more'),
      press:label=>children(header.left).find(n=>n.label===label).onPress() };
  }
  return { render, motions, back:()=>back(), reads:()=>reads, mibo };
}

test('the MiBo right-hand grid opens the appropriate editor and lets it handle back first',()=>{
  const app=mount();
  app.mibo.view.paperVersion=1;
  for (const section of ['notes','journal']){
    app.render().more.onOpen(section);
    const paper=app.render().find('paper');
    assert.equal(paper.section,section);
    assert.equal(paper.supported,true);
    paper.back.current=()=>true;
    assert.equal(app.back(),true);
    assert.equal(app.render().find('paper').section,section);
    paper.close();
    assert.equal(app.render().find('paper'),undefined);
  }
});

test('both top-left actions share a native anchored reveal; return keeps chat quiet until the exit finishes',()=>{
  const app=mount();
  const initial=app.render();
  const chat=initial.find('chat');
  let previous;
  for(const [name,type] of [['待办','todos'],['任务','tasks']]){
    app.render().press(name);
    const open=app.render();
    assert.ok(open.find(type));
    const style=open.panel.style[2];
    assert.equal(style.transformOrigin,'left top');
    if(previous)assert.deepEqual(style,previous);
    previous=style;
    assert.equal(open.find('chat').watchThrows,undefined);
    const enter=app.motions.at(-1);
    assert.equal(enter.toValue,1);
    assert.equal(enter.useNativeDriver,true);
    enter.finish();
    assert.equal(app.render().find('composer'),undefined);
    const reads=app.reads();
    app.mibo.view.replyCount=reads+1;
    if(type==='tasks')assert.equal(app.back(),true);
    else open.press('返回');
    const exit=app.render();
    assert.equal(exit.panel.pointerEvents,'none');
    assert.equal(exit.find('chat').watchThrows,undefined);
    assert.equal(app.reads(),reads);
    assert.equal(app.motions.at(-1).toValue,0);
    app.motions.at(-1).finish();
    const after=app.render();
    assert.equal(after.find(type),undefined);
    assert.equal(after.find('composer').draft,'未发送');
    assert.equal(after.find('chat').key,chat.key);
    assert.equal(after.find('chat').watchThrows,chat.watchThrows);
    assert.equal(app.reads(),reads+1);
  }
});
test('topic links open tasks directly; back unwinds detail, then panel; reduced motion has no timing',()=>{
  const app=mount(true);
  app.render().find('chat').onOpenTopic('topic-one');
  const tasks=app.render().find('tasks');
  assert.equal(tasks.initialTopicId,'topic-one');
  tasks.onTopicOpened();
  tasks.onDetailChange({kind:'topic'});
  app.render().press('返回');
  assert.equal(app.render().find('tasks').detail,undefined);
  assert.equal(app.back(),true);
  assert.equal(app.render().find('tasks'),undefined);
  assert.equal(app.motions.length,0);
});
test('late completion of an interrupted entrance cannot hide the composer after returning',()=>{
  const app=mount();
  app.render().press('待办');
  app.render().press('返回');
  app.render();
  app.motions[1].finish();
  app.motions[0].finish();
  assert.equal(app.render().find('composer').draft,'未发送');
});
