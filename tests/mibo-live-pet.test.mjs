import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {registerHooks} from 'node:module';
const hook=registerHooks({resolve(s,ctx,next){
  try{return next(s,ctx);}catch(e){
    if(e.code==='ERR_MODULE_NOT_FOUND'&&s.startsWith('./')&&!s.split('/').at(-1).includes('.'))return next(s+'.ts',ctx);
    throw e;
  }
}});
const {DirectCall}=await import('../src/mibo/live-direct.ts');
const {registerMobilePet}=await import('../src/mibo/mobile-pet.ts');
const {bindPetForCall}=await import('../src/mibo/live-pet-stage.ts');
hook.deregister();
const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve();};

async function start(t,provider,pet){
  t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
  const requests=[],issues=[],frames=[];
  const config={provider,model:provider==='qwen'?'qwen-audio-4.0-realtime-preview':'gpt-live-1.1',voice:'unused'};
  const ws={readyState:1,send(s){frames.push(JSON.parse(s));},close(){this.readyState=3;}};
  const rpc=async(method,args)=>{
    requests.push({method,args});
    if(method==='view')return {generation:'g',sequence:2,messages:[]};
    if(args[0]?.kind==='seed')return {identity:{},rows:[]};
    if(method==='send')return 'accepted';
    if(method==='voice-alpha-reply')return {text:'verified',hasFiles:false};
    return true;
  };
  const call=new DirectCall(rpc,config,{pet,connected:async()=>{},issue:s=>issues.push(s)},randomUUID,()=>ws);
  const emit=(data)=>ws.onmessage({data:JSON.stringify(data)});
  await call.start();ws.onopen();
  emit({type:provider==='qwen'?'session.updated':'session.started',session:{model:config.model,delegation:{type:'client'}}});
  await flush();
  t.after(async()=>{call.stop();emit({type:'session.closed'});await call.done;assert.deepEqual(issues,[]);});
  return {call,emit,requests,frames};
}
const perform=(id,args,name='mibo_perform')=>({type:'session.event',event:{type:'response.output_item.added',
  item:{status:'completed',type:'function_call',name,arguments:JSON.stringify(args),call_id:id}}});
const sample={steps:[{action:'wave',side:'right',parallel:[{action:'smile'}]}],bubble:'Hi'};

test('Qwen direct function feeds only the active opted-in maid and acknowledges delivery once',async t=>{
  const played=[];
  const off=registerMobilePet('my-host',async p=>{played.push(p);return true;});
  t.after(off);
  assert.equal(bindPetForCall('other-host'),undefined);
  const {emit,requests,frames,call}=await start(t,'qwen',bindPetForCall('my-host'));
  const [tool]=frames[0].session.tools;
  assert.equal(tool.name,'mibo_perform');assert.equal(tool.type,'function');
  assert.match(JSON.stringify(tool.parameters),/parallel/);
  assert.doesNotMatch(JSON.stringify(tool.parameters),/chair_in|deviceId|clipId|my-host/);
  const good=perform('a',sample);
  emit({...good,type:'response.event'});emit({...good,event:{...good.event,item:{...good.event.item,status:'in_progress'}}});
  emit(good);emit(good);emit(perform('busy',sample));
  await flush();
  const receipt=id=>JSON.parse(frames.find(f=>f.item?.call_id===id).item.output);
  assert.equal(played.length,1);
  assert.equal(played[0].steps[0].parallel[0].action,'smile');
  assert.equal(frames.filter(f=>f.item?.call_id==='a').length,1);
  assert.deepEqual(receipt('a'),{accepted:true,receipt:'received'});
  assert.equal(receipt('busy').accepted,false);
  for(const invalid of [perform('other',{...sample,deviceId:'other'}),perform('task',sample,'send'),
    perform('chair',{steps:[{action:'sit'}]}),perform('code',{steps:[{action:'eval'}]}),
    perform('invalid_layering',{steps:[{action:'wave',parallel:[{action:'wave'}]}]})]){
    emit(invalid);await flush();assert.equal(receipt(invalid.event.item.call_id).accepted,false);
  }
  off();
  const replace=registerMobilePet('my-host',async()=>assert.fail('stale calls must not bind a new view'));
  t.after(replace);
  emit(perform('stale',sample));await flush();
  assert.equal(receipt('stale').accepted,false);
  call.stop();emit(perform('late',sample));await flush();
  assert.ok(!frames.some(x=>x.item?.call_id==='late'));
  assert.equal(played.length,1);
  assert.ok(!requests.some(x=>x.method==='send'));
});

test('disabled Qwen does not expose a function or simulate delivery',async t=>{
  const {emit,frames}=await start(t,'qwen',bindPetForCall('my-host'));
  assert.equal(frames[0].session.tools,undefined);
  emit(perform('off',sample));await flush();
  assert.equal(JSON.parse(frames[1].item.output).accepted,false);
});

test('GPT-Live routes native delegations to the host without reclassifying gestures',async t=>{
  const played=[];
  const off=registerMobilePet('my-host',async p=>{played.push(p);return true;});t.after(off);
  const {emit,requests,frames}=await start(t,'openai',bindPetForCall('my-host'));
  assert.equal(frames[0].session.tools,undefined);
  emit(perform('spoof',sample));
  const speak=(id,delta,end)=>emit({type:'session.input_transcript.delta',delta,event_id:id,start_ms:end-300,end_ms:end});
  const delegate=(id,offset_ms)=>emit({type:'session.delegation.created',delegation:{id,target:'client'},offset_ms});
  speak('a','米宝，请先挥挥手，然后点头。',450);
  t.mock.timers.tick(1300);await flush();assert.equal(played.length,0);
  delegate('a',450);t.mock.timers.tick(1300);await flush();
  speak('b','挥挥手再发文件',4500);delegate('b',4500);t.mock.timers.tick(1300);await flush();
  off();
  speak('c','挥手',8500);delegate('c',8500);t.mock.timers.tick(1300);await flush();
  const sent=requests.filter(x=>x.method==='send').map(x=>x.args[0]);
  assert.deepEqual(sent.map(x=>x.text),['米宝，请先挥挥手，然后点头。','挥挥手再发文件','挥手']);
  assert.ok(sent.every(input=>input.mobileVoicePetCallId===frames[0].event_id));
  assert.equal(played.length,0);
});
