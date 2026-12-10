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
  assert.deepEqual(await s.settings(),{provider:'qwen',profile:{voice:'qingyou',configured:true,workspaceId:'ws-test'}});
  assert.deepEqual(await s.connection(),{provider:'qwen',model:'qwen-audio-4.0-realtime-preview',apiKey:'sk-fixture-qwen',voice:'qingyou',workspaceId:'ws-test'});
  await s.clear('qwen');assert.equal(await s.connection(),null);
  await s.select('openai');
  assert.deepEqual(await s.connection(),{provider:'openai',model:'gpt-live-1.1',apiKey:'sk-fixture-openai',voice:'bossa'});
  assert.equal(JSON.stringify(await s.settings()).includes('sk-fixture'),false);
  assert.equal(new Set(mobileVoiceCatalog.openai.map(v=>v.id)).size,38);
  assert.equal(new Set(mobileVoiceCatalog.qwen.map(v=>v.id)).size,9);
});

test('custom presets persist only for OpenAI and use the Live custom voice object',async()=>{
  const values=new Map();
  const s=createLocalVoiceStore({get:async k=>values.get(k)??null,set:async(k,v)=>{values.set(k,v);},remove:async k=>{values.delete(k);}});
  await s.saveCredential('openai','sk-fixture-openai');
  const presets=mobileVoiceOptions('openai').filter(v=>v.id.startsWith('voice_'));
  assert.deepEqual(presets.map(v=>v.name),['MiBo 自定义 · 温柔','MiBo 自定义 · 清冷']);
  for(const p of presets){
    await s.setVoice('openai',p.id);
    assert.equal((await s.settings()).profile.voice,p.id);
    assert.deepEqual(sessionStart(await s.connection(),'id','',[]).session.audio.output.voice,{id:p.id});
    await assert.rejects(s.setVoice('qwen',p.id));
  }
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
