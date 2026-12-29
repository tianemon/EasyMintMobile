import {test} from 'node:test';
import assert from 'node:assert/strict';
import {initialAvatar,resolveAvatar,readAvatar,saveCharacter} from '../src/mibo/portrait.ts';

test('independent portrait survives temporary following, disabled motion and restart',()=>{
  assert.deepEqual(resolveAvatar(initialAvatar,false,'teacher'),{id:'maid',variant:'svg',custom:undefined});
  const custom='mibo-avatar-a42.jpg';
  const prefs=readAvatar(JSON.stringify({...initialAvatar,id:'teacher',useCustom:true,custom,follow:true}));
  assert.deepEqual(resolveAvatar(prefs,true,'catgirl-nap'),{id:'catgirl',variant:'color'});
  assert.equal(resolveAvatar({...prefs,followVariant:'svg'},true,'teacher').variant,'svg');
  assert.equal(resolveAvatar(prefs,false,'energy').custom,custom);
  assert.equal(resolveAvatar({...prefs,follow:false},true,'energy').custom,custom);
  assert.equal(readAvatar('{"custom":"../unrelated","useCustom":true}').useCustom,false);
});
test('appearance save requires matching host acknowledgement and never overwrites nickname',async()=>{
  const calls=[];
  const rpc=async (...args)=>{calls.push(args);return args[1]==='save-profile'?{style:'teacher'}:'energy'};
  await saveCharacter(rpc,'a','energy',true,false);
  await assert.rejects(saveCharacter(rpc,'b','teacher',false,false));
  await saveCharacter(rpc,'c','teacher',false,true);
  assert.deepEqual(calls,[['a','save-appearance',[{style:'energy'}]],['c','save-profile',[{preferences:{style:'teacher'}}]]]);
  await assert.rejects(saveCharacter(rpc,'d','builder',true,true));
  await assert.rejects(saveCharacter(()=>undefined,'e','builder',true,true));
});
