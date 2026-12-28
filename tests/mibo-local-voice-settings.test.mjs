import assert from 'node:assert/strict';
import test from 'node:test';
import { sessionStart } from '../src/mibo/live-wire.ts';
import { createLocalVoiceStore, mobileVoiceCatalog, mobileVoiceOptions } from '../src/mibo/voice-settings.ts';

test('phone credentials stay per provider, selectors never rewrite secrets, and settings never expose keys',async()=>{
  const values=new Map(),writes=[];
  const s=createLocalVoiceStore({get:async k=>values.get(k)??null,set:async(k,v)=>{writes.push(k);values.set(k,v);},remove:async k=>{values.delete(k);}});
  assert.equal(await s.connection(),null);
  await s.saveCredential('openai','sk-fixture-openai');
  await s.setVoice('openai','bossa');
  const oldWrites=writes.filter(v=>v.endsWith('.credential')).length;
  await s.select('qwen');
  assert.equal(await s.connection(),null);
  await s.setVoice('qwen','qingyou');assert.equal(writes.filter(v=>v.endsWith('.credential')).length,oldWrites);
  await assert.rejects(s.setVoice('qwen','bossa'));await assert.rejects(s.saveCredential('qwen','sk-fixture-qwen','https://fake.example'));
  await assert.rejects(s.saveCredential('qwen','sk-fixture-qwen','other.domain'));
  await s.saveCredential('qwen',' sk-fixture-qwen ','ws-test');
  assert.deepEqual(await s.settings(),{provider:'qwen',model:'qwen-audio-4.0-realtime-preview',profile:{voice:'qingyou',configured:true,keyLength:'sk-fixture-qwen'.length,workspaceId:'ws-test'}});
  assert.deepEqual(await s.connection(),{provider:'qwen',model:'qwen-audio-4.0-realtime-preview',apiKey:'sk-fixture-qwen',voice:'qingyou',workspaceId:'ws-test'});
  await s.clear('qwen');assert.equal(await s.connection(),null);
  await s.select('openai');
  assert.deepEqual(await s.connection(),{provider:'openai',model:'gpt-live-1.1',apiKey:'sk-fixture-openai',voice:'bossa'});
  assert.equal(JSON.stringify(await s.settings()).includes('sk-fixture'),false);
  assert.equal(new Set(mobileVoiceCatalog.openai.map(v=>v.id)).size,48);
  assert.equal(new Set(mobileVoiceCatalog.qwen.map(v=>v.id)).size,9);
});

test('custom presets persist only for OpenAI and use the Live custom voice object',async()=>{
  const values=new Map();
  const s=createLocalVoiceStore({get:async k=>values.get(k)??null,set:async(k,v)=>{values.set(k,v);},remove:async k=>{values.delete(k);}});
  await s.saveCredential('openai','sk-fixture-openai');
  assert.equal(mobileVoiceOptions('openai').some(v=>v.id.startsWith('voice_')),false);
  const id='voice_example',key='easymint.mibo.device-voice.v1.openai.voice';
  values.set(key,id); // Previously selected locally; a fresh install has no presets.
  assert.deepEqual((await s.settings()).customVoices,[{id,name:id}]);
  await s.setVoice('openai','marin');
  assert.equal((await s.settings()).customVoices.length,1);
  await s.saveCustom(id,'演示');
  await s.setVoice('openai',id);
  assert.deepEqual(sessionStart(await s.connection(),'id','',[]).session.audio.output.voice,{id});
  await s.saveCustom(id,'新名称');
  assert.deepEqual((await s.settings()).customVoices,[{id,name:'新名称'}]);
  await assert.rejects(s.setVoice('qwen',id));
  await assert.rejects(s.saveCustom('invalid','名字'));
  await s.removeCustom(id);
  assert.equal((await s.connection()).voice,'marin');
  assert.deepEqual((await s.settings()).customVoices,[]);
  await assert.rejects(s.setVoice('openai',id));
  await s.setVoice('openai','marin');
  assert.equal(sessionStart(await s.connection(),'id','',[]).session.audio.output.voice,'marin');
});

test('Qwen recommended zhixia is saved and sent without changing the default voice',async()=>{
 const values=new Map();
 const s=createLocalVoiceStore({get:async k=>values.get(k)??null,set:async(k,v)=>{values.set(k,v);},remove:async k=>{values.delete(k);}});
 await s.select('qwen');await s.saveCredential('qwen','sk-fixture-qwen','ws-test');
 assert.equal((await s.connection()).voice,'yunshu');
 await s.setVoice('qwen','zhixia');
 const config=await s.connection();assert.equal(config.voice,'zhixia');
 assert.equal(sessionStart(config,'fixture','',[]).session.voice,'zhixia');
});

test('both OpenAI versions share a credential and catalogue but remember independent voice selections',async()=>{
  const prefix='easymint.mibo.device-voice.v1.';
  const values=new Map([[prefix+'provider','openai'],[prefix+'openai.voice','bossa'],
    [prefix+'openai.credential',JSON.stringify({apiKey:'sk-fixture-shared'})]]);
  const store=()=>createLocalVoiceStore({get:async k=>values.get(k)??null,set:async(k,v)=>{values.set(k,v);},remove:async k=>{values.delete(k);}});
  const s=store();
  const packet=async()=>sessionStart(await store().connection(),'fixture','',[]).session;
  assert.equal((await packet()).model,'gpt-live-1.1');
  await s.select('openai12');
  assert.equal((await packet()).model,'gpt-live-1.2');
  assert.equal((await packet()).audio.output.voice,'bossa');
  await s.setVoice('openai','bailin');
  assert.equal((await packet()).audio.output.voice,'bailin');
  assert.deepEqual((await packet()).input,[]);
  await s.select('openai');assert.equal((await packet()).audio.output.voice,'bossa');
  await s.select('qwen');assert.equal((await store().settings()).provider,'qwen');
  await s.select('openai12');assert.equal((await packet()).audio.output.voice,'bailin');
  await s.saveCustom('voice_fixture','自定义');await s.setVoice('openai','voice_fixture');
  assert.deepEqual((await packet()).audio.output.voice,{id:'voice_fixture'});
  await s.select('openai');await s.setVoice('openai','voice_fixture');
  await s.removeCustom('voice_fixture');assert.equal((await packet()).audio.output.voice,'marin');
  await s.select('openai12');assert.equal((await packet()).audio.output.voice,'marin');
  await s.setVoice('openai','default');assert.equal((await packet()).audio.output.voice,'marin');
  assert.deepEqual(mobileVoiceOptions('openai').slice(0,2).map(v=>v.id),['bailin','tanyang']);
  await s.clear('openai');await s.select('openai');assert.equal(await s.connection(),null);
});
