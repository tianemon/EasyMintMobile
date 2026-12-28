import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const src=readFileSync(new URL('../src/mibo/useMiBo.ts',import.meta.url),'utf8');
const status=src.slice(src.indexOf('  const statusSequence'),src.indexOf('  /** 重新读凭证本'));
const poll=src.slice(src.indexOf('  useEffect(',src.indexOf('  const retry = useCallback')),src.indexOf('  const restartService'));
const script=ts.transpile('(async()=>{'+status+';await refreshStatus();'+poll+'})()',{target:ts.ScriptTarget.ES2022});
async function simulate(failures,{live=true,revoked=false,ready=true}={}){
  const states=[];
  let reads=0,checks=0,suspended=false;
  const link={
    status:async()=>{
      if(++reads<=failures)throw Error('timeout');
      return {instanceId:'host',state:'connected'};
    },
    recoveryStatus:async()=>{checks++;return {workerState:ready?'ready':'starting'};},
    matchesInstance:id=>id==='host',suspend:()=>{suspended=true;}
  };
  const ctx={active:{},phase:'connected',phaseRef:{current:'connected'},eventEpoch:{current:live?{}:null},
    linkRef:{current:link},useCallback:f=>f,useEffect:f=>f(),useRef:current=>({current}),
    setPhase:x=>{states.push(x);ctx.phase=ctx.phaseRef.current=x;},
    setHostStatus(){},setError(){},setRecovery(){},offlineReason:String,MiBoError:class extends Error{},
    isRevoked:()=>revoked,isCertificateChanged:()=>false,setTimeout(){},clearTimeout(){}};
  await vm.runInNewContext(script,ctx);
  await new Promise(setImmediate);
  return {reads,checks,states,suspended};
}
test('a single failed status read does not interrupt a live chat',async()=>{
  assert.deepEqual(await simulate(1),{reads:2,checks:0,states:['connected'],suspended:false});
});
test('a ready guard triggers authenticated recovery when the stream never closed',async()=>{
  assert.deepEqual(await simulate(2),{reads:3,checks:1,states:['offline','connected'],suspended:false});
  assert.deepEqual((await simulate(3)).states,['offline','offline']);
  assert.deepEqual((await simulate(2,{ready:false})).states,['offline']);
});
test('do not restore from the guard alone or retry revoked credentials',async()=>{
  assert.deepEqual(await simulate(1,{live:false}),{reads:1,checks:1,states:['offline'],suspended:false});
  assert.deepEqual(await simulate(1,{revoked:true}),{reads:1,checks:0,states:['revoked'],suspended:true});
});
