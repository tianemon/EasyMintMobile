// Every composer uses the same device recorder. Serialize native transitions,
// including teardown after a late start, but never wait on ASR to open the mic.
let recorderTail:Promise<void>=Promise.resolve();
function nativeTransition<T>(operation:()=>Promise<T>):Promise<T>{
  const next=recorderTail.then(operation);
  recorderTail=next.then(()=>{},()=>{});
  return next;
}

// A recording belongs to one mounted chat. A stop and a send can join the
// same transcription; only a valid nonempty result may promote a draft to send.
export function dictationComposer<R>(ops:{
  start:()=>Promise<void>; stop:()=>Promise<R>; cancel:()=>void|Promise<void>;
  transcribe:(r:R)=>Promise<string>; discard:(r:R)=>Promise<void>;
  phase:(p:'idle'|'preparing'|'recording'|'transcribing')=>void;
  error:(reason:string)=>void; append:(text:string)=>string;
  begin?:()=>void;
  send:(merged:string)=>void; owner:()=>string;
}){
  type Run={owner:string;stage:'opening'|'recording'|'transcribing';send:boolean};
  let run:Run|undefined;
  const live=(r:Run)=>run===r&&r.owner===ops.owner();
  async function finish(r:Run){
    if(!live(r)||r.stage!=='recording')return;
    r.stage='transcribing';ops.phase('transcribing');
    try{
      const file=await nativeTransition(()=>ops.stop());
      let text:string;
      try{if(!live(r))return;text=(await ops.transcribe(file)).trim();}finally{await ops.discard(file);}
      if(!live(r))return;
      if(!text){ops.error('没有识别到语音，草稿未发送。');return;}
      const merged=ops.append(text);if(r.send)ops.send(merged);
    }catch(e){if(live(r))ops.error(e instanceof Error?e.message:String(e));}
    finally{if(run===r){run=undefined;ops.phase('idle');}}
  }
  return {
    async toggle(){
      if(run){await finish(run);return;}
      ops.begin?.();
      const r:Run=run={owner:ops.owner(),stage:'opening',send:false};ops.phase('preparing');
      try{
        await nativeTransition(async()=>{
          if(!live(r))return;
          await ops.start();
          if(!live(r)){await ops.cancel();return;}
          r.stage='recording';ops.error('');ops.phase('recording');
        });
        if(live(r)&&r.send)await finish(r);
      }
      catch(e){if(live(r)){run=undefined;ops.error(e instanceof Error?e.message:String(e));ops.phase('idle');}}
    },
    finishForSend(){if(!run)return false;run.send=true;void finish(run);return true;},
    cancel(){const r=run;run=undefined;if(r?.stage==='recording')void nativeTransition(async()=>{await ops.cancel();}).catch(()=>{});if(r)ops.phase('idle');},
  };
}
