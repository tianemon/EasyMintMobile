import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { setImmediate } from 'node:timers/promises';
import vm from 'node:vm';
import ts from 'typescript';
import { component, nodes } from './composer-fixture.mjs';
import * as settings from '../src/mibo/voice-settings.ts';

const src = new URL('../src/mibo/voice-samples.ts', import.meta.url);
const samples = {};
vm.runInNewContext(ts.transpileModule(readFileSync(src,'utf8'), {
  compilerOptions:{module:ts.ModuleKind.CommonJS},
}).outputText, {exports:samples, require:path=>new URL(path,src)});

test('all built-ins have a bundled sample, OpenAI default aliases Marin, custom voices stay private',()=>{
  for(const [provider,voices] of Object.entries(settings.mobileVoiceCatalog)){
    for(const {id} of voices){
      const file=samples.voiceSample(provider,id);
      assert(file.pathname.endsWith('/'+provider+'-'+id+'.m4a'));
      assert.equal(readFileSync(file).toString('ascii',4,8),'ftyp');
    }
  }
  assert.equal(samples.voiceSample('openai','default'),samples.voiceSample('openai','marin'));
  assert.equal(samples.voiceSample('openai','voice_example'),undefined);
  for(const v of settings.mobileVoiceCatalog.qwen){
    assert.equal(v.detail,['poxiao','wulong','xuesong'].includes(v.id)?'男声':'女声');
  }
});

test('preview switches, stops and releases without selecting a voice or requiring credentials',async()=>{
  const players=[],saved=[];
  const render=component('screens/MiBoLocalVoiceSettings','MiBoLocalVoiceSettings',{overrides:{
    '../mibo/voice-settings':{
      ...settings,readLocalVoiceSettings:async()=>({provider:'qwen',profile:{voice:'yunshu',configured:false}}),
      saveLocalVoice:async(...args)=>saved.push(args),
    },
    '../mibo/voice-samples':samples,
    'expo-audio':{createAudioPlayer(source){
      const player={source,addListener(_,fn){this.status=fn;return {remove(){player.removed=true;}};},
        play(){this.played=true;},release(){this.released=true;}};
      players.push(player);
      return player;
    }},
  }});
  const find=label=>nodes(render()).find(n=>n.props.accessibilityLabel===label);
  const tap=label=>find(label).props.onPress();
  render();await setImmediate();
  tap('音色，云舒 · 女声');
  tap('试听 知夏');
  assert(players[0].played);
  assert(players[0].source.pathname.endsWith('qwen-zhixia.m4a'));
  tap('试听 破晓');
  assert(players[0].released && players[0].removed);
  players[0].status({didJustFinish:true});
  tap('停止试听 破晓');
  assert(players[1].released);
  tap('试听 破晓');
  players[2].status({didJustFinish:true});
  assert(players[2].released);
  tap('试听 云舒');
  players[3].status({error:'audio error'});
  assert(nodes(render()).some(n=>n.props.children==='无法播放试听音频，请重试'));
  tap('试听 破晓');
  tap('关闭选项');
  assert(players[4].released);
  assert.equal(saved.length,0);
  tap('音色，云舒 · 女声');
  tap('试听 云舒');
  nodes(render()).find(n=>n.props.accessibilityRole==='radio').props.onPress();
  await setImmediate();
  assert(players[5].released);
  assert.deepEqual(saved,[['qwen','zhixia']]);
});
