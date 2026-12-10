import type {RTCPeerConnection,MediaStream} from 'react-native-webrtc';
import type {LiveSocket} from './live-direct';
type Deps={peer:()=>RTCPeerConnection;mic:()=>Promise<MediaStream>;fetch:typeof fetch};
type Dc=ReturnType<RTCPeerConnection['createDataChannel']>;
/** Audio is always native RTC. Only Qwen keeps a separate control/signaling connection. */
export function rtcControl(key:string,deps:Deps,levels:(reports:Awaited<ReturnType<RTCPeerConnection['getStats']>>)=>void,qwen?:LiveSocket):LiveSocket & {mute:(v:boolean)=>void}{
  const pc=deps.peer(),abort=new AbortController(),channels:Dc[]=[];
  let state=0,media:MediaStream|undefined,muted=false,started=false,sessionId='',answerApplied=false,answerEvent='',qwenReady=false;
  let meter:ReturnType<typeof setInterval>|undefined,sampling=false;
  const close=()=>{
    if(state===3)return;state=3;abort.abort();clearInterval(meter);
    try{qwen?.close();for(const c of channels)c.close();}finally{try{pc.close();}finally{media?.release();media=undefined;}}
  };
  const fail=(reason:string)=>{if(state!==3){close();socket.onclose?.({code:1006,reason});}};
  function ready(){
    if(state===3||!channels.some(c=>c.readyState==='open'))return;
    if(qwen){
      if(!answerApplied||pc.connectionState!=='connected'||qwenReady)return;
      qwenReady=true;for(const t of media?.getAudioTracks()??[])t.enabled=!muted;
      socket.onmessage?.({data:answerEvent});
    }
    if(!meter)meter=setInterval(async()=>{if(sampling)return;sampling=true;
      try{const r=await pc.getStats();if(state!==3)levels(r);}catch{/* meter is optional */}finally{sampling=false;}
    },100);
  }
  function bind(dc:Dc){
    channels.push(dc);dc.addEventListener('open',ready);
    dc.addEventListener('close',()=>{if(!qwen||!channels.some(c=>c.readyState==='open'))fail('RTC 数据通道已关闭');});
    if(!qwen)dc.addEventListener('message',e=>{
      if(state===3||typeof e.data!=='string')return;
      try{const d=JSON.parse(e.data);if(d.type==='session.started'&&(!sessionId||d.session?.id!==sessionId))return;}catch{return;}
      socket.onmessage?.({data:e.data});
    });
  }
  bind(pc.createDataChannel('oai-events'));
  if(qwen)pc.addEventListener('datachannel',e=>bind(e.channel));
  pc.addEventListener('connectionstatechange',()=>pc.connectionState==='failed'?fail('RTC 连接失败'):ready());
  function checkAnswer(s:unknown):s is string{return typeof s==='string'&&s.startsWith('v=0')&&s.includes('m=audio ')&&s.includes('m=application ');}
  async function negotiate(d:{event_id?:string;session:Record<string,unknown>}){
    const stream=await deps.mic();
    if(abort.signal.aborted){stream.release();return;}media=stream;
    for(const t of stream.getAudioTracks()){t.enabled=!qwen&&!muted;pc.addTrack(t,stream);}
    if(qwen)pc.addTransceiver('video',{direction:'recvonly'}); // Required SDP section, never capture camera.
    await pc.setLocalDescription(await pc.createOffer());
    const until=Date.now()+(qwen?15000:5000);
    while(!abort.signal.aborted&&pc.iceGatheringState!=='complete'&&Date.now()<until)await new Promise(r=>setTimeout(r,50));
    if(abort.signal.aborted)return;const sdp=pc.localDescription?.sdp;
    if(!sdp?.includes('a=candidate:'))throw Error('未取得 RTC 网络候选地址');
    if(qwen){
      if(qwen.readyState!==1||!sdp.includes('m=video '))throw Error('百炼 RTC 信令未就绪');
      qwen.send(JSON.stringify({...d,session:{...d.session,transport:{type:'rtc',sdp}}}));return;
    }
    const response=await deps.fetch('https://api.openai.com/v1/live/sessions',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({session:d.session,transport:{type:'webrtc',sdp}}),signal:abort.signal});
    if(!response.ok)throw Error('RTC 协商 HTTP '+response.status);
    const data=await response.json();if(abort.signal.aborted)return;
    if(typeof data?.session?.id!=='string'||!checkAnswer(data?.transport?.sdp))throw Error('RTC 应答缺少媒体或事件通道');
    sessionId=data.session.id;await pc.setRemoteDescription({type:'answer',sdp:data.transport.sdp});
  }
  const socket:LiveSocket & {mute:(v:boolean)=>void}={
    get readyState(){return state;},onopen:null,onmessage:null,onclose:null,onerror:null,close,
    mute(v){muted=v;for(const t of media?.getAudioTracks()??[])t.enabled=!v&&(!qwen||qwenReady);},
    send(text){if(state!==1)return false;
      if(!started){const d=JSON.parse(text);if(d.type!==(qwen?'session.update':'session.start'))return false;started=true;
        void negotiate(d).catch(e=>fail(e instanceof Error?e.message:'RTC 协商失败'));return true;}
      if(qwen){if(qwen.readyState!==1)return false;return qwen.send(text)!==false;}
      const dc=channels[0];if(dc.readyState!=='open')return false;dc.send(text);return true;
    },
  };
  const opened=()=>{if(state===0){state=1;socket.onopen?.();}};
  if(!qwen)queueMicrotask(opened);
  else{
    qwen.onopen=opened;qwen.onerror=()=>fail('百炼 RTC 信令失败');qwen.onclose=e=>fail(e.reason||'百炼 RTC 信令已关闭');
    // Select the control connection as the sole source of transcripts and tool events.
    qwen.onmessage=e=>{
      if(state===3||typeof e.data!=='string')return;
      let d;try{d=JSON.parse(e.data);}catch{return;}
      if(d.type==='session.updated'){
        if(answerEvent)return;const t=d.session?.transport;
        if(t?.type!=='rtc'||!checkAnswer(t.sdp)){fail('百炼未确认 RTC 应答');return;}
        answerEvent=e.data;
        void pc.setRemoteDescription({type:'answer',sdp:t.sdp.trim().replace(/\r?\n/g,'\r\n')+'\r\n'}).then(()=>{answerApplied=true;ready();},()=>fail('百炼 RTC 应答无效'));return;
      }
      socket.onmessage?.({data:e.data});
    };
  }
  return socket;
}
