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
  const listeners = new Set();
  const rn = {
    Animated:{ View:'animated', Value:class {
      setValue(v) { this.value = v; }
      interpolate(args) { return args; }
    }, timing:(_, config) => ({
      start:done => motions.push({ ...config, finish:() => done({finished:true}) }), stop() {},
    })},
    Easing:{ out:x => x, in:x => x }, StyleSheet:{ create:x=>x },
    Platform:{OS:'android'}, Keyboard:{dismiss(){}}, AppState:{
      currentState:'active',
      addEventListener:(_,fn)=>{ listeners.add(fn);return {remove:()=>listeners.delete(fn)}; },
    },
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
    '../components/MiBoNotice':{MiBoNotice:function MiBoNotice(){}},
    '../components/Header':{ HeaderAction:'action', HEADER_HEIGHT:44 },
    './MiBoPackageHost':{usePackages:()=>({}),PackageButton:'plugin-button'},
    '../components/MiBoComposer':{ MiBoComposer:'composer' },
    '../components/useReduceMotion':{ useReduceMotion:()=>reduced },
    '../components/useTransientNotice':{ useTransientNotice:()=>['',()=>{}] },
    '../theme/tokens':{darkColors:{}}, '../theme/theme-context':{ useThemedStyles:()=>({}), useTheme:()=>({colors:{}}) },
    '../mibo/MiBoLiveCall':{ MiBoLiveCall:'call' }, '../mibo/chat-outbox':{miboChatActivity:()=>({})},
    '../mibo/useChatVoiceCards':{ useChatVoiceCards:()=>[] }, '../mibo/delivery-card':{ singleFlight:()=>()=>{} },
    '../hooks/useChatDock':{ chatImePlane:(_, children)=>children, useChatDock:()=>({}) }, '../voice/dictation-send':{ dictationComposer:()=>({cancel(){}}) },
    './MiBoTasks':{ MiBoTasks:'tasks' }, './MiBoTodos':{ MiBoTodos:'todos' }, './MiBoChat':{ MiBoChat:'chat' },
    './MiBoPaper':{ MiBoPaperModal:'paper' },
  };
  function load(file) {
    const source=readFileSync(new URL('../src/screens/'+file,import.meta.url),'utf8');
    const js=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const exports={};
    vm.runInNewContext(js,{exports,setTimeout,clearTimeout,require:name=>deps[name]??{}});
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
    return { find, panel, notice:nodes.find(n=>n.type?.name==='MiBoNotice'), more:children(header.right).find(n=>n.type==='more'),
      press:label=>children(header.left).find(n=>n.label===label).onPress() };
  }
  const appState = value => {
    rn.AppState.currentState=value;
    for(const listener of listeners) listener(value);
  };
  return { render, motions, back:()=>back(), reads:()=>reads, mibo, props, appState };
}

test('the hub replaces the chat menu and the note source can return to its todo list',()=>{
  const app=mount();
  assert.equal(app.render().more,undefined);
  app.render().press('待办');
  app.render().find('todos').openNote('note', 'row');
  const paper=app.render().find('paper');
  assert.equal(paper.section,'notes');
  assert.equal(paper.jump.item,'row');
  paper.close();
  assert.ok(app.render().find('todos'));
  assert.equal(app.render().find('paper'),undefined);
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


test('MiBo waits ten visible foreground seconds across attempts and resets after background or recovery', t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {mibo,render,appState,props}=mount();
  const notice=()=>render().notice;
  mibo.phase='connecting';
  assert.equal(notice(),undefined);
  t.mock.timers.tick(6000);
  appState('background');
  mibo.phase='offline';
  assert.equal(notice(),undefined);
  t.mock.timers.tick(60000);
  appState('active');
  t.mock.timers.tick(5000);
  mibo.phase='connecting';
  assert.equal(notice(),undefined);
  appState('active');
  t.mock.timers.tick(4999);
  mibo.phase='offline';
  assert.equal(notice(),undefined);
  t.mock.timers.tick(1);
  assert.equal(notice().action.label,'重试');
  appState('background');
  appState('active');
  assert.equal(notice(),undefined);
  t.mock.timers.tick(9999);
  mibo.phase='connected';
  assert.equal(notice(),undefined);
  t.mock.timers.tick(10000);
  mibo.phase='connecting';
  assert.equal(notice(),undefined);
  t.mock.timers.tick(10000);
  assert.match(notice().text,/正在连接/);
  mibo.active.instanceId='two';
  assert.equal(notice(),undefined);
  props.coveredBySettings=true;
  assert.equal(notice(),undefined);
  t.mock.timers.tick(12000);
  props.coveredBySettings=false;
  assert.equal(notice(),undefined);
  t.mock.timers.tick(10000);
  assert.match(notice().text,/正在连接/);
  mibo.phase='connected';
  assert.equal(notice(),undefined);
});

test('reconnect delay only filters connection feedback, preserving explicit errors and recovery actions',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {mibo,render,props}=mount();
  mibo.phase='offline';
  props.onOpenMiBoSettings=()=>{};
  mibo.recovery={workerState:'starting',canRestart:true};
  assert.equal(render().notice,undefined);
  mibo.actionError='发送失败';
  assert.equal(render().notice.text,'发送失败');
  mibo.actionError='';
  t.mock.timers.tick(10000);
  assert.equal(render().notice.action.label,'打开主机设置');
  mibo.phase='connected';
  mibo.recovery=undefined;
  assert.equal(render().notice,undefined);
  mibo.phase='offline';
  assert.equal(render().notice,undefined);
  mibo.phase='revoked';
  assert.equal(render().notice.action.label,'重新配对');
  mibo.phase='needs-model';
  assert.match(render().notice.text,/模型/);
});
