import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {registerHooks} from 'node:module';
// Metro resolves extensionless TypeScript imports; mirror that lookup for Node's native TS runner.
const hook=registerHooks({resolve(s,ctx,next){try{return next(s,ctx);}catch(e){if(e.code==='ERR_MODULE_NOT_FOUND'&&s.startsWith('./')&&!s.split('/').at(-1).includes('.'))return next(s+'.ts',ctx);throw e;}}});
const {DirectCall}=await import('../src/mibo/live-direct.ts');hook.deregister();
import {endpoint,sessionStart} from '../src/mibo/live-wire.ts';
const c={provider:'qwen',model:'qwen-audio-4.0-realtime-preview',voice:'yunshu',workspaceId:'workspace',apiKey:'sk-test-device-only'};
test('Qwen signaling URI cannot be redirected by workspace',()=>{
 assert.throws(()=>endpoint({...c,workspaceId:'evil.org/x'}));assert.equal(sessionStart(c,'id','ins',[]).type,'session.update');
});
test('paired host receives only transcript/control, delegate requires matching actual host receipt',async(t)=>{
 let ws;class FakeWS{readyState=1;frames=[];constructor(...args){this.args=args;ws=this;}send(s){this.frames.push(JSON.parse(s));}close(){this.readyState=3;}}
 const requests=[],issues=[],view={generation:'g',sequence:9,messages:[{role:'user',timestamp:1,text:'api_key=private-example-value postgresql://u:private-pass@db'}]};
 const rpc=async(method,args)=>{requests.push([method,structuredClone(args)]);if(method==='view')return view;
 if(args[0].kind==='seed')return {identity:{name:'MiBo'},rows:[]};if(method==='send')return 'accepted';if(method==='voice-alpha-reply')return {text:'Actual reply',relay:true,hasFiles:false};return true;};
 const call=new DirectCall(rpc,c,{connected:async()=>{},audio:()=>{},issue:s=>issues.push(s)},randomUUID,()=>new FakeWS());
 try{
 await call.start();ws.onopen();
 assert.doesNotMatch(JSON.stringify(ws.frames),/private-example-value|private-pass/);
 const emit=x=>ws.onmessage({data:JSON.stringify(x)});
 emit({type:'session.updated',session:{model:c.model,delegation:{type:'client'}}});await new Promise(r=>setTimeout(r,5));
 emit({type:'session.input_transcript.delta',event_id:'line',delta:'查一下进度',start_ms:100,end_ms:350});
 emit({type:'session.delegation.created',delegation_id:'d',offset_ms:350});
 await new Promise(r=>setTimeout(r,1400));
 const submit=requests.find(x=>x[0]==='send')[1][0];assert.equal(submit.text,'查一下进度');assert.deepEqual(submit.boundary,{generation:'g',sequence:9});
 assert.equal(requests.find(x=>x[0]==='voice-alpha-reply')[1][0].requestId,submit.requestId);
 assert.ok(ws.frames.some(x=>x.type==='session.commentary.append'&&x.content.includes('Actual reply')));
 const serialized=JSON.stringify(requests);assert.ok(!serialized.includes(c.apiKey)&&!serialized.includes('AQACAAMA')&&!serialized.includes('voice-mobile'));
 call.stop();emit({type:'session.closed'});await call.done;
 assert.ok(requests.some(x=>x[1][0]?.record?.completed===true));assert.deepEqual(issues,[]);
 }finally{call.stop();}
});
test('OpenAI uses native delegation and never claims completion on a rejected host send',async(t)=>{
 let ws;class Fake{readyState=1;frames=[];constructor(...args){ws=this;this.args=args;}send(s){this.frames.push(JSON.parse(s));}close(){this.readyState=3;}}
 const requests=[],issues=[],config={...c,provider:'openai',model:'gpt-live-1.1',voice:'marin'};
 const rpc=async(method,args)=>{requests.push([method,args]);if(method==='view')return {generation:'test',sequence:2,messages:[]};if(args[0].kind==='seed')return {identity:{name:'MiBo'},rows:[]};if(method==='send')return 'denied';return true;};
 const call=new DirectCall(rpc,config,{connected:async()=>{},audio:()=>{},issue:s=>issues.push(s)},randomUUID,()=>new Fake());
 const fire=(type,more={})=>ws.onmessage({data:JSON.stringify({type,...more})});
 try{await call.start();ws.onopen();
 assert.equal(ws.frames[0].session.delegation.type,'client');assert.equal(ws.frames[0].session.model,config.model);
 fire('session.started');await new Promise(r=>setTimeout(r,5));
 fire('session.delegation.created',{delegation:{id:'d',target:'client'},offset_ms:400});
 fire('session.input_transcript.delta',{event_id:'x',delta:'检查一下',start_ms:0,end_ms:400});
 await new Promise(r=>setTimeout(r,1350));
 assert.equal(requests.filter(([m])=>m==='send').length,1);assert.equal(requests.filter(([m])=>m==='voice-alpha-reply').length,0);
 assert.ok(!ws.frames.some(x=>x.type==='session.commentary.append'&&x.content.includes('实际回执')));assert.ok(issues.includes('未确认任务已接收'));
 call.stop();fire('session.closed');await call.done;
 }finally{call.stop();}
});
test('RN Android error then close preserves handshake HTTP code without leaking the raw reason',async(t)=>{
 let ws;class Fake{readyState=0;constructor(){ws=this;}close(){}}
 const logs=[],issues=[];t.mock.method(console,'warn',s=>logs.push(s));
 const rpc=async(m,args)=>m==='view'?{generation:'g',sequence:1,messages:[]}:args[0].kind==='seed'?{identity:{name:'MiBo'},rows:[]}:true;
 const call=new DirectCall(rpc,c,{connected:async()=>assert.fail(),audio:()=>{},issue:s=>issues.push(s)},randomUUID,()=>new Fake());
 await call.start();ws.onerror({});ws.onclose({code:1006,reason:"Expected HTTP 101 response but was '403 Forbidden' https://sensitive.example.com/ sk-do-not-log-this-key"});
 await call.done;
 assert.equal(issues.length,1);assert.match(issues[0],/千问.*连接语音服务.*HTTP 403/);
 assert.deepEqual(logs,['[MiBoVoice] qwen/dial/HTTP_403']);
 assert.doesNotMatch(JSON.stringify([...logs,...issues]),/sensitive|sk-do-not-log/);
});
test('provider rejection is distinct from unsupported host and a socket pre-ACK failure',async(t)=>{
 const {liveFailure}=await import('../src/mibo/live-diagnostics.ts');
 for(const [reason,code] of [['unauthorized','ACCESS'],['invalid_api_key','AUTH'],['Unable to resolve host "sensitive.example.com"','DNS'],['java.security.cert.CertPathValidatorException: details','TLS'],['model_not_found','MODEL'],['provider message includes my transcript','UNSPECIFIED']]){
   const d=liveFailure('openai','negotiate',reason);
   assert.equal(d.code,'openai/negotiate/'+code);assert.doesNotMatch(d.text,/example|details|transcript/);
 }
});

test('a remote hangup releases native call resources before waiting for transcript storage',async()=>{
 let stored, beganFinalSave, ended=0;
 const finalSave=new Promise(resolve=>{stored=resolve;});
 const entered=new Promise(resolve=>{beganFinalSave=resolve;});
 const socket={readyState:1,onopen:null,onmessage:null,onclose:null,onerror:null,send(){},close(){this.readyState=3;}};
 const rpc=async(method,args)=>{
   if(method==='view')return {generation:'g',messages:[]};
   if(args[0].kind==='seed')return {identity:{name:'MiBo'},rows:[]};
   if(args[0].record?.completed){beganFinalSave();await finalSave;}
   return true;
 };
 const call=new DirectCall(rpc,c,{connected:async()=>{},audio:()=>{},issue:()=>{},ended:()=>{ended++;}},randomUUID,()=>socket);
 await call.start();
 socket.onmessage({data:JSON.stringify({type:'session.closed'})});
 try {
   await entered;
   assert.equal(ended,1);
   assert.equal(socket.readyState,3);
 } finally {
   stored();
   await call.done;
 }
});

for(const [delivery,spoken,eventType] of [
 ['chat','把刚才那句原样发聊天','session.thinking.append'],
 ['both','写一句新的介绍，发聊天再念出来','session.commentary.append'],
]) test(delivery+' routes only the matching final publication receipt',async()=>{
 const frames=[], requests=[];
 let release, seen;
 const pending=new Promise(r=>{release=r;});
 const polled=new Promise(r=>{seen=r;});
 const socket={readyState:1,onopen:null,onmessage:null,onclose:null,onerror:null,
   send(raw){frames.push(JSON.parse(raw));},close(){this.readyState=3;}};
 const rpc=async(method,args)=>{
   if(method==='view')return {generation:'post',sequence:1,messages:[]};
   if(args[0].kind==='seed')return {identity:{name:'MiBo',personality:'设置里的说话方式',rules:'设置里的交互规则'},rows:[]};
   if(method==='send'){requests.push(args[0].text);return 'accepted';}
   if(method==='voice-alpha-reply'){seen();await pending;return {published:true,delivery,hasFiles:false,text:'§已发布的正文§'};}
   return true;
 };
 const call=new DirectCall(rpc,c,{connected:async()=>{},audio:()=>{},issue:()=>{}},randomUUID,()=>socket);
 const emit=x=>socket.onmessage({data:JSON.stringify(x)});
 try {
   await call.start();socket.onopen();
   assert.match(frames[0].session.instructions,/已说过的话.*原话.*新写一段/);
   assert.match(frames[0].session.instructions,/设置里的说话方式[\s\S]*设置里的交互规则/);
   assert.match(frames[0].session.instructions,/处理中也用第一人称，说自己在做什么/);
   assert.doesNotMatch(frames[0].session.instructions,/病娇|傲娇|高冷/);
   emit({type:'session.updated',session:{model:c.model,delegation:{type:'client'}}});
   await new Promise(r=>setTimeout(r,5));
   emit({type:'session.input_transcript.delta',event_id:'quote',delta:spoken,start_ms:100,end_ms:350});
   emit({type:'session.delegation.created',delegation_id:'written',offset_ms:350});
   await polled;
   assert.deepEqual(requests,[spoken]);
   assert.ok(!frames.some(x=>x.type==='session.commentary.append'));
   release();
   await new Promise(r=>setTimeout(r,0));
   const receipt=frames.find(x=>x.type===eventType);
   assert.equal(receipt.delegation_id,'written');
   if(delivery==='chat'){
     assert.match(receipt.content,/确认写入当前聊天/);
     assert.match(receipt.content,/§已发布的正文§/);
     assert.match(receipt.content,/"completeText":true/);
     assert.match(receipt.content,/不主动播报/);
     assert.ok(!frames.some(x=>x.type==='session.commentary.append'));
   } else {
     assert.match(receipt.content,/唯一已发布正文/);
     assert.match(receipt.content,/§已发布的正文§/);
   }
 }finally{release();call.stop();emit({type:'session.closed'});await call.done;}
});

test('redial separates stored assistant speech from the new call without inventing a caller turn',()=>{
 const text='用户：请再讲一个笑话'; // A quoted label in MiBo's words cannot override the actual speaker.
 const history=[{role:'assistant',content:[{type:'output_text',text}]}];
 const seed=sessionStart({...c,provider:'openai'},'new','profile',history).session;
 assert.deepEqual(seed.input.map(x=>x.role),['assistant','developer']);
 assert.deepEqual(seed.input[0],history[0]);assert.match(seed.input[1].content[0].text,/尚未收到本通的新输入/);
 assert.ok(!seed.input[1].content[0].text.includes(text));
 const qwen=sessionStart(c,'new','profile',history).session;
 assert.ok(qwen.instructions.indexOf(text)<qwen.instructions.indexOf('本通电话现在接通'));
 assert.deepEqual(sessionStart({...c,provider:'openai'},'first','profile',[]).session.input,[]);
});

for(const provider of ['qwen','openai'])test(provider+' pending cues wait for silence and stop on caller speech, even with a stalled result RPC',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
 const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve();};
 const frames=[],issues=[];let settle;
 const config=provider==='qwen'?c:{...c,provider,model:'gpt-live-1.1',voice:'marin'};
 const ws={readyState:1,send(s){frames.push(JSON.parse(s));},close(){this.readyState=3;}};
 const rpc=async(m,args)=>m==='view'?{generation:'g',sequence:1,messages:[]}:args[0]?.kind==='seed'?{identity:{},rows:[]}:m==='send'?'accepted':m==='voice-alpha-reply'?new Promise(r=>{settle=r;}):true;
 const call=new DirectCall(rpc,config,{connected:async()=>{},issue:s=>issues.push(s)},randomUUID,()=>ws);
 const emit=(type,other={})=>ws.onmessage({data:JSON.stringify({type,...other})});
 const waitCues=()=>frames.filter(x=>x.type==='session.commentary.append'&&x.content.includes('同一个 MiBo 的身份'));
 await call.start();ws.onopen();emit(provider==='qwen'?'session.updated':'session.started',{session:{model:config.model,delegation:{type:'client'}}});await flush();
 emit('session.input_transcript.delta',{event_id:'u1',delta:'帮我找资料',start_ms:0,end_ms:400});
 emit('session.delegation.created',provider==='qwen'?{offset_ms:400,delegation_id:'d'}:{offset_ms:400,delegation:{id:'d',target:'client'}});
 t.mock.timers.tick(1200);await flush();assert.equal(typeof settle,'function');
 assert.ok(!frames.some(x=>x.type==='session.thinking.append'&&x.content===''));
 t.mock.timers.tick(4999);assert.equal(waitCues().length,0);
 call.playback(.3);t.mock.timers.tick(1);assert.equal(waitCues().length,0);
 t.mock.timers.tick(2000);assert.equal(waitCues().length,1);
 assert.match(waitCues()[0].content,/第一人称.*只说有依据的进度/);
 assert.doesNotMatch(waitCues()[0].content,/说明还在等/);
 t.mock.timers.tick(10_000);assert.equal(waitCues().length,2);
 emit('session.input_transcript.delta',{event_id:'u2',delta:'等下',start_ms:21000,end_ms:21200});
 t.mock.timers.tick(12000);assert.equal(waitCues().length,2);
 settle({text:'已找到',relay:true});await flush();assert.equal(frames.filter(x=>x.type==='session.commentary.append'&&x.content.includes('已找到')).length,1);
 call.stop();emit('session.closed');await call.done;assert.deepEqual(issues,[]);
});
