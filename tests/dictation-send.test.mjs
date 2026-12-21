import test from 'node:test';
import assert from 'node:assert/strict';
import {dictationComposer} from '../src/voice/dictation-send.ts';
import {insertDictation} from '../src/voice/use-dictation-selection.ts';

test('dictation replaces a selected range or inserts at the caret without losing surrounding text', () => {
  assert.deepEqual(insertDictation('前文后文', '语音', { start: 2, end: 2 }), { text: '前文语音后文', selection: { start: 4, end: 4 } });
  assert.deepEqual(insertDictation('前文选中后文', '语音', { start: 2, end: 4 }), { text: '前文语音后文', selection: { start: 4, end: 4 } });
  assert.equal(insertDictation('前文', '语音').text, '前文语音');
});
function fixture(){
 let done,draft='旧',owner='a',clip=0,discard=0;const sent=[],errors=[];
 const gate=new Promise(resolve=>{done=resolve;});
 const control=dictationComposer({owner:()=>owner,start:async()=>{},cancel:()=>{},stop:async()=>++clip,
 transcribe:async()=>gate,discard:async()=>{discard++;},phase:()=>{},error:e=>errors.push(e),
 append:t=>draft+=t,send:t=>sent.push(t)});
 return {control,done,sent,errors,edit:d=>draft=d,switch:()=>{owner='b';control.cancel();},state:()=>[clip,discard,draft]};
}
test('stop then double-send merges into the latest draft and submits only once after full recognition',async()=>{
 const f=fixture();await f.control.toggle();const stopped=f.control.toggle();f.control.finishForSend();f.control.finishForSend();
 f.edit('修订');assert.deepEqual(f.sent,[]);f.done('语音');await stopped;assert.deepEqual(f.state(),[1,1,'修订语音']);assert.deepEqual(f.sent,['修订语音']);
});
test('empty result and changing conversation never dispatch stale content',async()=>{
 for(const change of [false,true]){
 const f=fixture();await f.control.toggle();const stopped=f.control.toggle();f.control.finishForSend();if(change)f.switch();
 f.done(change?'wrong conversation':'  ');await stopped;assert.deepEqual(f.state(),[1,1,'旧']);assert.deepEqual(f.sent,[]);}
});
test('ASR failure never posts text or drops attachments, and can retry a new recording',async()=>{
 const sent=[],errors=[],files=['draft file'];let fail=true,discarded=0;
 const c=dictationComposer({owner:()=>'a',start:async()=>{},stop:async()=>1,cancel:()=>{},phase:()=>{},error:e=>errors.push(e),
  transcribe:async()=>{if(fail)throw Error('ASR failed');return '完整';},discard:async()=>{discarded++;},append:t=>'草稿'+t,send:t=>sent.push([t,...files])});
 await c.toggle();let done=c.toggle();c.finishForSend();await done;
 assert.deepEqual(sent,[]);assert.ok(errors.includes('ASR failed'));fail=false;
 await c.toggle();done=c.toggle();c.finishForSend();await done;
 assert.deepEqual(sent,[['草稿完整','draft file']]);assert.equal(discarded,2);
});
test('preparing is not recording; Send during start waits for native ready and for transcription',async()=>{
 let startReady;const gate=new Promise(r=>{startReady=r;});const phases=[],sent=[];let stopped=0;
 const c=dictationComposer({owner:()=>'same',start:()=>gate,stop:async()=>++stopped,cancel:()=>{},phase:p=>phases.push(p),error:()=>{},
  transcribe:async()=>'话',discard:async()=>{},append:t=>'原文'+t,send:t=>sent.push(t)});
 const starting=c.toggle();assert.deepEqual(phases,['preparing']);c.finishForSend();assert.equal(stopped,0);
 startReady();await starting;assert.deepEqual(phases,['preparing','recording','transcribing','idle']);assert.deepEqual(sent,['原文话']);assert.equal(stopped,1);
});

test('a late native start is torn down before a replacement composer can acquire the shared recorder',async()=>{
 let permitStart,releaseMic,started=false,active=false,starts=0,cancels=0;
 const open=new Promise(r=>{permitStart=r;});
 const closed=new Promise(r=>{releaseMic=r;});
 const phases=[],errors=[];
 const ops={owner:()=>'same',start:async()=>{
   if(active)throw Error('busy');
   if(++starts===1){started=true;await open;}
   active=true;
 },stop:async()=>{},cancel:async()=>{if(++cancels===1)await closed;active=false;},
 transcribe:async()=>'',discard:async()=>{},phase:p=>phases.push(p),error:e=>{if(e)errors.push(e);},append:t=>t,send:()=>{}};
 const old=dictationComposer(ops),fresh=dictationComposer(ops);
 const first=old.toggle();await Promise.resolve();assert.ok(started);old.cancel();
 const second=fresh.toggle();permitStart();await new Promise(r=>setImmediate(r));
 assert.equal(cancels,1);assert.equal(starts,1);assert.equal(phases.at(-1),'preparing');
 releaseMic();await Promise.all([first,second]);
 assert.deepEqual(errors,[]);assert.equal(starts,2);assert.equal(active,true);assert.equal(phases.at(-1),'recording');
 fresh.cancel();await new Promise(r=>setImmediate(r));assert.equal(active,false);
});
