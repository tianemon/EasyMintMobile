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
test('OpenAI 1.2 sends the saved owner address once at empty-history startup, never as a new message',async()=>{
 const frames=[];
 const socket={readyState:1,onopen:null,onmessage:null,onclose:null,onerror:null,
   send(raw){frames.push(JSON.parse(raw));},close(){this.readyState=3;}};
 const address='测试专用称呼';
 const rules='仅在当前私人通话中直接称呼本人时使用以下称呼。\n'+JSON.stringify({address})+'\n'+'规则'.repeat(3000)+'配置里的工作规则';
 const rpc=async(method,args)=>{
   if(method==='view')return {generation:'owner-call',sequence:1,messages:[]};
   if(args[0].kind==='seed')return {identity:{name:'MiBo',personality:'配置里的人格',rules},rows:[]};
   return true;
 };
 const config={...c,provider:'openai',model:'gpt-live-1.2',voice:'voice_mobile_fixture'};
 const call=new DirectCall(rpc,config,{connected:async()=>{},audio:()=>{},issue:()=>{}},randomUUID,()=>socket);
 try {
   await call.start();socket.onopen();
   assert.equal(frames.length,1);
   assert.equal(frames[0].type,'session.start');
   const session=frames[0].session;
   assert.equal(session.model,'gpt-live-1.2');
   assert.deepEqual(session.audio.output.voice,{id:'voice_mobile_fixture'});
   assert.deepEqual(session.input,[]);
   assert.equal(session.instructions.split(address).length,2);
   assert.ok(session.instructions.includes(rules));
   assert.match(session.instructions,/配置里的人格[\s\S]*配置里的工作规则/);
 }finally{call.stop();socket.onmessage({data:JSON.stringify({type:'session.closed'})});await call.done;}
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
   assert.match(frames[0].session.instructions,/第一人称简短确认一次，等结果时不用反复报进度/);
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
     assert.match(receipt.content,/静默保留正文/);
     assert.match(receipt.content,/用户后来要求念时按原文读/);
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

for(const provider of ['qwen','openai'])test(provider+' no timed speech while waiting on a stalled result RPC',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
 const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve();};
 const frames=[],issues=[];let settle;
 const config=provider==='qwen'?c:{...c,provider,model:'gpt-live-1.1',voice:'marin'};
 const ws={readyState:1,send(s){frames.push(JSON.parse(s));},close(){this.readyState=3;}};
 const rpc=async(m,args)=>m==='view'?{generation:'g',sequence:1,messages:[]}:args[0]?.kind==='seed'?{identity:{},rows:[]}:m==='send'?'accepted':m==='voice-alpha-reply'?new Promise(r=>{settle=r;}):true;
 const call=new DirectCall(rpc,config,{connected:async()=>{},issue:s=>issues.push(s)},randomUUID,()=>ws);
 const emit=(type,other={})=>ws.onmessage({data:JSON.stringify({type,...other})});
 const waitCues=()=>frames.filter(x=>x.type==='session.commentary.append');
 await call.start();ws.onopen();emit(provider==='qwen'?'session.updated':'session.started',{session:{model:config.model,delegation:{type:'client'}}});await flush();
 emit('session.input_transcript.delta',{event_id:'u1',delta:'帮我找资料',start_ms:0,end_ms:400});
 emit('session.delegation.created',provider==='qwen'?{offset_ms:400,delegation_id:'d'}:{offset_ms:400,delegation:{id:'d',target:'client'}});
 t.mock.timers.tick(1200);await flush();assert.equal(typeof settle,'function');
 assert.ok(!frames.some(x=>x.type==='session.thinking.append'&&x.content===''));
 assert.match(frames[0].session.instructions,/等结果时不用反复报进度/);
 assert.doesNotMatch(frames[0].session.instructions,/概括说自己还在处理/);
 t.mock.timers.tick(5000);await flush();assert.equal(waitCues().length,0);
 t.mock.timers.tick(15000);await flush();assert.equal(waitCues().length,0);
 emit('session.input_transcript.delta',{event_id:'u2',delta:'等下',start_ms:21000,end_ms:21200});
 t.mock.timers.tick(60000);await flush();assert.equal(waitCues().length,0);
 settle({text:'已找到',relay:true});await flush();assert.equal(frames.filter(x=>x.type==='session.commentary.append'&&x.content.includes('已找到')).length,1);
 call.stop();emit('session.closed');await call.done;assert.deepEqual(issues,[]);
});

for(const mode of ['final','hangup','timeout'])test('linked voice task keeps its original request without intermediate speech: '+mode,async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
 const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve();};
 const frames=[],issues=[],submits=[],reads=[];
 const ws={readyState:1,send(s){frames.push(JSON.parse(s));},close(){this.readyState=3;}};
 let final=false;
 const rpc=async(m,args)=>{
   const a=args[0];
   if(m==='view')return {generation:'g',sequence:1,messages:[]};
   if(a?.kind==='seed')return {identity:{},rows:[]};
   if(m==='send'){submits.push(a.requestId);return 'accepted';}
   if(m==='voice-alpha-reply'){
     reads.push(a);
     if(reads.length===1)return null;
     if(reads.length===3)throw Error('transient read failure');
     if(final)return {text:'Windows CPU 12%',hasFiles:false,relay:true};
     return {pending:true,text:reads.length===2?'':'已交给 Windows',hasFiles:false};
   }
   return true;
 };
 const call=new DirectCall(rpc,c,{connected:async()=>{},issue:s=>issues.push(s)},randomUUID,()=>ws);
 const emit=(type,other={})=>ws.onmessage({data:JSON.stringify({type,...other})});
 const tick=async(ms)=>{t.mock.timers.tick(ms);await flush();};
 const spoken=()=>frames.filter(x=>x.type==='session.commentary.append');
 await call.start();ws.onopen();emit('session.updated',{session:{model:c.model,delegation:{type:'client'}}});await flush();
 emit('session.input_transcript.delta',{event_id:'u1',delta:'查一下 Windows 负载',start_ms:0,end_ms:400});
 emit('session.delegation.created',{offset_ms:400,delegation_id:'d'});
 await tick(1200);await tick(800);assert.equal(reads.length,2);
 await tick(2999);assert.equal(reads.length,2);
 await tick(1);await tick(3000);assert.equal(reads.length,4);
 await tick(90_000);assert.equal(reads.length,5);
 assert.deepEqual(issues,[]);assert.deepEqual(spoken(),[]);
 if(mode==='timeout'){
   await tick(600_000-96_800-1);assert.deepEqual(issues,[]);
   await tick(1);assert.deepEqual(issues,['已提交，尚未收到结果']);
 }
 if(mode==='hangup'){call.stop();emit('session.closed');await call.done;}
 const before=reads.length;final=true;await tick(3000);await tick(600_000);
 assert.equal(submits.length,1);
 for(const read of reads)assert.deepEqual(read,{generation:'g',requestId:submits[0]});
 if(mode==='final'){
   assert.equal(reads.length,before+1);assert.equal(spoken().length,1);
   assert.equal(spoken()[0].delegation_id,'d');assert.match(spoken()[0].content,/Windows CPU 12%/);
 }else{assert.equal(reads.length,before);assert.deepEqual(spoken(),[]);}
 if(mode!=='timeout')assert.deepEqual(issues,[]);
 if(mode!=='hangup'){call.stop();emit('session.closed');await call.done;}
});

for(const ended of [false,true])test('voice result deadline is independent of a stuck RPC; hangup='+ended,async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
 const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve();};
 const frames=[],issues=[],submits=[],reads=[],records=[];
 let respond;
 const ws={readyState:1,send(s){frames.push(JSON.parse(s));},close(){this.readyState=3;}};
 const rpc=async(m,args,timeout)=>{
   const arg=args[0];
   if(m==='view')return {generation:'g',sequence:1,messages:[]};
   if(arg?.kind==='seed')return {identity:{},rows:[]};
   if(arg?.record)records.push(arg.record);
   if(m==='send'){submits.push(arg.requestId);return 'accepted';}
   if(m==='voice-alpha-reply'){reads.push([arg.requestId,timeout]);return new Promise(r=>{respond=r;});}
   return true;
 };
 const call=new DirectCall(rpc,c,{connected:async()=>{},issue:s=>issues.push(s)},randomUUID,()=>ws);
 const emit=(type,other={})=>ws.onmessage({data:JSON.stringify({type,...other})});
 await call.start();ws.onopen();emit('session.updated',{session:{model:c.model,delegation:{type:'client'}}});await flush();
 emit('session.input_transcript.delta',{event_id:'u',delta:'帮我找资料',start_ms:0,end_ms:400});
 emit('session.delegation.created',{offset_ms:400,delegation_id:'d'});
 t.mock.timers.tick(1200);await flush();assert.equal(submits.length,1);assert.deepEqual(reads,[[submits[0],10000]]);
 if(ended){call.stop();emit('session.closed');await call.done;}
 t.mock.timers.tick(90_000);await flush();
 assert.deepEqual(issues,ended?[]:['已提交，尚未收到结果']);
 respond({text:'late unique body',relay:true});await flush();
 assert.ok(!JSON.stringify(frames).includes('late unique body'));
 assert.equal(submits.length,1);assert.equal(reads.length,1);
 if(!ended){call.stop();emit('session.closed');await call.done;}
 assert.deepEqual(records.at(-1).diagnostics.map(x=>x.stage),['native','accepted',...(ended?[]:['timeout'])]);
});

test('three exact mobile receipts survive rejection, repeated error, wrong ACK type and retryable read error',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
 const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve();};
 const frames=[],issues=[],requests=[],records=[],attempts=new Map();
 const ws={readyState:1,send(s){frames.push(JSON.parse(s));},close(){this.readyState=3;}};
 const rpc=async(m,args)=>{
   const arg=args[0];
   if(m==='view')return {generation:'g',sequence:1,messages:[]};
   if(arg?.kind==='seed')return {identity:{},rows:[]};
   if(arg?.record)records.push(arg.record);
   if(m==='send'){requests.push(arg.requestId);return 'accepted';}
   if(m==='voice-alpha-reply'){
     const count=(attempts.get(arg.requestId)??0)+1;attempts.set(arg.requestId,count);
     if(count===1)throw Error('temporary host read error');
     const i=requests.indexOf(arg.requestId)+1;
     return i===2?{text:'written only',published:true,delivery:'chat'}:{text:'verified '+i,relay:true};
   }
   return true;
 };
 const call=new DirectCall(rpc,c,{connected:async()=>{},issue:s=>issues.push(s)},randomUUID,()=>ws);
 const emit=(type,other={})=>ws.onmessage({data:JSON.stringify({type,...other})});
 await call.start();ws.onopen();emit('session.updated',{session:{model:c.model,delegation:{type:'client'}}});await flush();
 for(let i=1;i<=3;i++){
   emit('session.input_transcript.delta',{event_id:'u'+i,delta:'帮我找第 '+i+' 条',start_ms:10000*i,end_ms:10000*i+400});
   emit('session.delegation.created',{offset_ms:10000*i+400,delegation_id:'d'+i});
   t.mock.timers.tick(1200);await flush();t.mock.timers.tick(800);await flush();
   const results=frames.filter(f=>f.delegation_id==='d'+i);
   assert.equal(results.length,1);
   assert.equal(results[0].type,i===2?'session.thinking.append':'session.commentary.append');
   const id=results[0].event_id;
   if(i===1){
     emit('session.thinking.appended',{client_event_id:id});
     emit('error',{error:{client_event_id:id,message:'private provider reason'}});
     emit('error',{client_event_id:id});
   }else{
     emit(i===2?'session.thinking.appended':'session.commentary.appended',{client_event_id:id});
     emit('error',{client_event_id:id});
   }
   await flush();
 }
 assert.deepEqual([...attempts.values()],[2,2,2]);assert.equal(requests.length,3);
 assert.deepEqual(issues,['语音端未能接收这条结果，原请求没有重复提交。']);
 call.stop();emit('session.closed');await call.done;
 const diagnostics=records.at(-1).diagnostics.filter(x=>x.stage.startsWith('result-'));
 assert.deepEqual(diagnostics.map(x=>[x.stage,x.requestId]),[
   ['result-sent',requests[0]],['result-rejected',requests[0]],
   ['result-sent',requests[1]],['result-acked',requests[1]],
   ['result-sent',requests[2]],['result-acked',requests[2]],
 ]);
 assert.doesNotMatch(JSON.stringify(diagnostics),/private provider reason|written only|verified/);
});

test('only verified ordinary text on the same active GPT call is synced silently once',async()=>{
 for(const provider of ['openai','qwen']){
  const config={...c,provider,model:provider==='qwen'?c.model:'gpt-live-1.1'};
  const frames=[],reads=[],issues=[];
  const ws={readyState:1,send(s){frames.push(JSON.parse(s));},close(){}};
  const rpc=async(m,args)=>{
    if(m==='view')return {generation:'g',sequence:3,messages:[]};
    if(args[0]?.kind==='seed')return {identity:{},rows:[]};
    if(m==='voice-alpha-input'){
      const ref=args[0];reads.push(ref);assert.ok(ref.id);
      return ref.requestId==='foreign'?null:{accepted:true,imageCount:ref.requestId==='image'?1:0};
    }
    if(m==='voice-alpha-reply'){
      assert.deepEqual(args,[{generation:'g',requestId:'approved'}]);
      return {text:'主机确认结果',hasFiles:false};
    }
    if(m==='send')throw Error('must not send again');
    return true;
  };
  const call=new DirectCall(rpc,config,{connected:async()=>{},issue:x=>issues.push(x)},randomUUID,()=>ws);
  const emit=d=>ws.onmessage({data:JSON.stringify(d)});
  await call.start();ws.onopen();
  emit({type:provider==='openai'?'session.started':'session.updated',session:{model:config.model,delegation:{type:'client'}}});
  await new Promise(r=>setTimeout(r,0));
  try{
    await call.absorbTyped({generation:'old',requestId:'other-generation',text:'不可分享'});
    await call.absorbTyped({generation:'g',requestId:'foreign',text:'另一台设备'});
    await call.absorbTyped({generation:'g',requestId:'image',text:'图片'});
    const candidate={generation:'g',requestId:'approved',text:'确认过的文字 api_key=unsafe-example'};
    await Promise.all([call.absorbTyped(candidate),call.absorbTyped(candidate)]);
    await call.absorbTyped(candidate);
    await new Promise(r=>setTimeout(r,0));
    const silent=frames.filter(x=>x.type==='session.thinking.append');
    assert.ok(!frames.some(x=>x.type==='session.commentary.append'));
    if(provider==='openai'){
      assert.deepEqual(reads.map(x=>x.requestId),['foreign','image','approved']);
      assert.equal(silent.length,2);assert.ok(silent.every(x=>x.delegation_id===null));
      assert.match(silent[0].content,/确认过的文字/);assert.match(silent[1].content,/主机确认结果/);
      assert.doesNotMatch(JSON.stringify(silent),/unsafe-example|另一台设备/);
      emit({type:'error',client_event_id:silent[0].event_id});
      assert.deepEqual(issues,[]);
    }else {assert.deepEqual(reads,[]);assert.deepEqual(silent,[]);}
  }finally{call.stop();emit({type:'session.closed'});await call.done;}
 }
});

for(const provider of ['openai','qwen'])test('inline '+provider+' relay is independent of archive lag and keeps the original request identity',async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
 const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve();};
 const frames=[],requests=[],archives=[];
 const ws={readyState:1,send(s){frames.push(JSON.parse(s));},close(){this.readyState=3;}};
 const resultText='已取到原文'.repeat(provider==='qwen'?1400:300)+"\n \\ \" 补充条件：遵循原文 🧪";
 const hold=Promise.withResolvers();
 const rpc=async(m,[arg])=>{
   requests.push([m,arg]);
   if(m==='view')return {generation:'gen',sequence:1,messages:[],supportsVoiceHandoff:true};
   if(arg?.kind==='seed')return {identity:{},rows:[]};
   if(arg?.record){archives.push(arg.record);if(arg.record.fragments.length)await hold.promise;}
   if(m==='send')return 'accepted';
   if(m==='voice-alpha-reply')return {text:resultText,relay:true};
   return true;
 };
 const call=new DirectCall(rpc,{...c,provider},{connected:async()=>{},issue:()=>{}},randomUUID,()=>ws);
 const emit=(type,other={})=>ws.onmessage({data:JSON.stringify({type,...other})});
 await call.start();ws.onopen();emit(provider==='openai'?'session.started':'session.updated',{session:{model:c.model,delegation:{type:'client'}}});await flush();
 assert.match(JSON.stringify(frames[0]),/initiate native client delegation in the same turn/);
 assert.doesNotMatch(JSON.stringify(frames[0]),/Before delegating, briefly acknowledge/);
 emit('session.input_transcript.delta',{event_id:'u',delta:' 查一下资料 ',start_ms:0,end_ms:400});
 emit('session.delegation.created',{offset_ms:400,delegation_id:'d',delegation:{id:'d',target:'client'}});
 t.mock.timers.tick(800);await flush();t.mock.timers.tick(400);await flush();
 assert.equal(requests.filter(([m])=>m==='view').length,1);
 const sends=requests.filter(([m])=>m==='send');assert.equal(sends.length,1);const send=sends[0][1];
 assert.equal(send.text,' 查一下资料 ');assert.equal(send.voiceHandoff.callId,archives[0].id);
 assert.deepEqual(send.voiceHandoff.refs,['u']);assert.equal(send.voiceHandoff.fragments[0].text,send.text);
 assert.deepEqual(requests.find(([m])=>m==='voice-alpha-reply')[1],{generation:'gen',requestId:send.requestId,waitMs:4000,linked:false});
 const pieces=[];
 {
   while(!frames.some(e=>e.type==='session.commentary.append')){
     const part=frames.filter(e=>e.type==='session.thinking.append'&&e.content.startsWith('[结果正文资料')).at(-1);
     assert.ok(part&&part.delegation_id==='d');
     assert.ok(Buffer.byteLength(part.content)<=(provider==='openai'?500:16384));
     const body=JSON.parse(part.content.split('\n')[1]);pieces.push(body.text);
     assert.equal(body.part,pieces.length);
     emit('session.commentary.appended',{client_event_id:part.event_id}); // wrong ACK never advances
     assert.equal(frames.filter(e=>e.type==='session.thinking.append'&&e.content.startsWith('[结果正文资料')).at(-1),part);
     emit('session.thinking.appended',{client_event_id:part.event_id});
     assert.ok(pieces.length<40);
   }
   assert.equal(pieces.join(''),resultText);
 }
 const append=frames.find(e=>e.type==='session.commentary.append');
 assert.match(append.content,/正文已按顺序完整提供/);
 emit('error',{error:{client_event_id:append.event_id,code:'invalid_event',message:'do not store this'}});
 hold.resolve(true);call.stop();emit('session.closed');await call.done;
 const diagnostic=archives.at(-1).diagnostics.at(-1);
 assert.equal(diagnostic.providerCode,'invalid_event');assert.equal(diagnostic.stage,'result-rejected');
 assert.ok(!JSON.stringify(archives).includes('do not store this'));
});

test('mobile carries a spoken scope across a pause and forwards more than eight outstanding native requests', async t=>{
 t.mock.timers.enable({apis:['setTimeout','Date'],now:1000});
 const flush=async()=>{for(let i=0;i<32;i++)await Promise.resolve();};
 const requests=[];
 const ws={readyState:1,send(){},close(){this.readyState=3;}};
 const rpc=async(m,[arg])=>{
   if(m==='view')return {generation:'gen',sequence:1,messages:[],supportsVoiceHandoff:true};
   if(arg?.kind==='seed')return {identity:{},rows:[]};
   if(m==='send'){requests.push(arg);return 'accepted';}
   if(m==='voice-alpha-reply')return new Promise(()=>{});
   return true;
 };
 const call=new DirectCall(rpc,{...c,provider:'openai'},{connected:async()=>{},issue:()=>{}},randomUUID,()=>ws);
 const emit=(type,other={})=>ws.onmessage({data:JSON.stringify({type,...other})});
 const transcript=(id,start_ms,end_ms,delta)=>emit('session.input_transcript.delta',{event_id:id,start_ms,end_ms,delta});
 const delegate=(id,offset_ms)=>emit('session.delegation.created',{offset_ms,delegation:{id,target:'client'}});
 await call.start();ws.onopen();emit('session.started');await flush();
 transcript('earlier',100,900,'不要改正式配置。');
 delegate('ask-0',900);
 emit('session.output_transcript.delta',{event_id:'native-ack',start_ms:1000,end_ms:1300,delta:'我看看'});
 const continuation=[];
 for(let i=1;i<=12;i++){
   t.mock.timers.tick(1000);await flush();
   const text=i===12?'只看服务是否在线。  ':'条件'+i+'，';
   continuation.push(text);
   transcript('continuation-'+i,2900+1000*i,3500+1000*i,text);
 }
 t.mock.timers.tick(1300);await flush();
 assert.equal(requests[0].text,'不要改正式配置。'+continuation.join(''));
 assert.deepEqual(requests[0].voiceHandoff.refs,['earlier',...continuation.map((_,i)=>'continuation-'+(i+1))]);
 for(let i=1;i<=10;i++){
   const offset=16500+4000*i;
   transcript('word-'+i,offset-400,offset,'后续请求 '+i);
   delegate('ask-'+i,offset);
   t.mock.timers.tick(1300);await flush();
 }
 assert.equal(requests.length,11);
 call.stop();emit('session.closed');await call.done;
});

for(const provider of ['openai','qwen'])test(provider+' negotiates locally with host-prepared history only once',async()=>{
 const requests=[],frames=[];
 const input=[{role:'assistant',content:[{type:'output_text',text:'接续暗号'}]}];
 const rpc=async(method,args)=>{
   requests.push([method,args]);
   if(method==='view')return {generation:'g',supportsVoiceContinuation:true,hasOlder:true,messages:[{role:'user',text:'不要重复界面消息',timestamp:1}]};
   if(args[0]?.kind==='seed')return {identity:{name:'MiBo'},rows:[],continuation:{input,seededReplies:['r'],partial:false}};
   return true;
 };
 const socket={readyState:1,onopen:null,onmessage:null,onclose:null,onerror:null,send(s){frames.push(JSON.parse(s));},close(){this.readyState=3;}};
 const config={...c,provider,model:provider==='openai'?'gpt-live-1.2':c.model};
 const call=new DirectCall(rpc,config,{connected:async()=>{},audio:()=>{},issue:()=>{}},randomUUID,()=>socket);
 try{
   await call.start();socket.onopen();
   assert.deepEqual(requests[1],[ 'voice-alpha-history',[{kind:'seed',generation:'g',format:provider}] ]);
   assert.equal(requests.filter(([method])=>method==='view').length,1);
   assert.ok(!JSON.stringify(requests).includes(config.apiKey));
   assert.equal(JSON.stringify(frames).split('接续暗号').length,2);
   assert.ok(!JSON.stringify(frames).includes('不要重复界面消息'));
   assert.equal(frames[0].type,provider==='openai'?'session.start':'session.update');
   if(provider==='openai')assert.equal(frames[0].session.store,false);
 }finally{call.stop();socket.onmessage({data:JSON.stringify({type:'session.closed'})});await call.done;}
});

test('an omitted turn is signalled only at startup without replaying a synthetic user message',async()=>{
 const frames=[];
 const rpc=async(method,args)=>{
   if(method==='view')return {generation:'g',supportsVoiceContinuation:true,messages:[]};
   if(args[0]?.kind==='seed')return {identity:{name:'MiBo'},rows:[],continuation:{input:[],seededReplies:[],partial:true,omittedAt:123456789}};
   return true;
 };
 const socket={readyState:1,onopen:null,onmessage:null,onclose:null,onerror:null,send(s){frames.push(JSON.parse(s));},close(){this.readyState=3;}};
 const call=new DirectCall(rpc,{...c,provider:'openai',model:'gpt-live-1.2'},{connected:async()=>{},audio:()=>{},issue:()=>{}},randomUUID,()=>socket);
 try{
   await call.start();socket.onopen();
   assert.equal(frames.length,1);
   assert.deepEqual(frames[0].session.input,[]);
   assert.ok(frames[0].session.instructions.includes(new Date(123456789).toISOString()));
   assert.match(frames[0].session.instructions,/未载入正文/);
 }finally{call.stop();socket.onmessage({data:JSON.stringify({type:'session.closed'})});await call.done;}
});
