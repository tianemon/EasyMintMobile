import {waitingForVoiceResult} from './mibo-voice-wait';
import {liveFailure,type LiveStage} from './live-diagnostics';
import {LiveTurn} from './live-turn';
import {sessionStart} from './live-wire';
import {sendArgs} from './chat-args';
import type {LocalVoiceConnection} from './voice-settings';
import type {MintBotView} from './types';
type Rpc=<T>(method:string,args?:unknown[])=>Promise<T>|undefined;
type Seed={identity:{name:string;personality:string;rules:string};rows:{role:'user'|'assistant';text:string;timestamp:number;mirrored?:boolean;canonicalRequestId?:string}[]};
type Reply={text:string;hasFiles:boolean;published?:true;relay?:true;outcome?:string;delivery?:string};
export interface LiveSocket {
  readonly readyState:number;
  onopen:(()=>void)|null;
  onmessage:((event:{data:unknown})=>void)|null;
  onclose:((event:{code:number;reason?:string})=>void)|null;
  onerror:(()=>void)|null;
  send(text:string):void|boolean;
  close():void;
}
type ConnectControl=(config:LocalVoiceConnection)=>LiveSocket;
type Hooks={connected:()=>Promise<void>;issue:(s:string)=>void;ended?:()=>void};
type Hand={requestId:string;fragments:string[];delivery:'voice'};
type Diagnostic={at:number;stage:string;delegationId?:string;requestId?:string;clientEventId?:string};
const scrub=(s:string)=>s.replace(/(\b(?:password|passwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?token|session[_-]?token|bearer)\b\s*[:=]\s*)(["']?)([^\s"',;{}]{4,})/gi,'$1$2***')
  .replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi,'$1$2:***@').replace(/(?:sk-(?:proj-)?[\w-]{12,}|Bearer\s+[\w.\-]{12,})/gi,'[密钥已隐藏]');
export class DirectCall {
  private stage:LiveStage='view';
  private readonly turn:LiveTurn;
  private socket?:LiveSocket;
  private stopWait?:()=>void;
  private cueIds=new Set<string>();
  private ended=false; private ready=false; private closing=false;
  private startedAt?:number; private view?:MintBotView; private opened=false;
  private timers=new Set<ReturnType<typeof setTimeout>>();
  private sync=Promise.resolve(); private stored=0; private flush=false;
  private hands:Hand[]=[];private traces:Diagnostic[]=[];
  private receipts=new Map<string,{req:string;del:string}>();
  private candidate?:string; private quiet?:ReturnType<typeof setTimeout>;
  private finishDone:()=>void=()=>{};
  readonly done=new Promise<void>(r=>{this.finishDone=r;});
  private rpc:Rpc;private config:LocalVoiceConnection;private hooks:Hooks;private uuid:()=>string;
  private readonly connectSocket:ConnectControl;
  constructor(rpc:Rpc,config:LocalVoiceConnection,hooks:Hooks,uuid:()=>string,connectSocket:ConnectControl){
    this.rpc=rpc;this.config=config;this.hooks=hooks;this.uuid=uuid;this.connectSocket=connectSocket;this.turn=new LiveTurn(uuid,true);
  }
  private async host<T>(method:string,args:unknown[]){const p=this.rpc<T>(method,args);if(!p)throw Error('MiBo 未连接');return p;}
  private later(fn:()=>void,ms:number){const t=setTimeout(()=>{this.timers.delete(t);fn();},ms);this.timers.add(t);return t;}
  private send(data:object){if(this.socket?.readyState!==1)return false;return this.socket.send(JSON.stringify(data))!==false;}
  private trace(stage:string,del?:string,req?:string,event?:string){this.traces.push({at:Date.now(),stage,delegationId:del,requestId:req,clientEventId:event});if(this.traces.length>128)this.traces.shift();}
  private persist(completed=false,complete=false){
    this.sync=this.sync.catch(()=>{}).then(async()=>{
      const until=this.turn.fragments.length,fragments=this.turn.fragments.slice(this.stored,until);
      const record={id:this.turn.id,generation:this.view!.generation,fragments,completed,complete,mediaStarted:this.startedAt,
        ...(completed?{mediaEnded:Date.now()}:{}),handoffs:this.hands.slice(),diagnostics:this.traces.slice()};
      if(await this.host('voice-alpha-history',[{kind:'store',record}])!==true)throw Error('主机未保存语音记录');
      this.stored=until;
    });return this.sync;
  }
  private archive(){if(this.flush)return;this.flush=true;this.later(()=>{this.flush=false;void this.persist().catch(()=>this.hooks.issue('语音记录尚未同步'));},800);}
  async start(){
    try{
      const view=this.view=await this.host<MintBotView>('view',[80]);
      this.stage='seed';const seed=await this.host<Seed>('voice-alpha-history',[{kind:'seed',generation:view.generation}]);
      if(this.closing)return;
      this.stage='register';await this.persist();this.opened=true;
      if(this.closing){await this.persist(true,false);return;}
      const config=this.config;
      this.stage='dial';const ws=this.socket=this.connectSocket(config);
      this.later(()=>{if(!this.ready&&!this.closing)void this.fail('timeout');},20000);
      ws.onopen=()=>{
        if(this.closing)return;
        this.stage='negotiate';try{const ids=new Set(view.messages.map(m=>m.requestId).filter(Boolean));
        const history=[...view.messages,...seed.rows.filter(r=>!(r.mirrored&&r.canonicalRequestId&&ids.has(r.canonicalRequestId)))].filter(r=>r.text?.trim()).sort((a,b)=>a.timestamp-b.timestamp);
        let remaining=4800;
        const input=history.reverse().slice(0,56).flatMap(r=>{const text=scrub(r.text).slice(-Math.min(remaining,900));if(remaining<=0)return [];remaining-=text.length;return [{role:r.role,content:[{type:r.role==='user'?'input_text':'output_text',text}]}];}).reverse();
        const identity=seed.identity;
        const policy=[
          '你是同一个 MiBo 的语音端，文字端是你的另一种表达和工作方式。人格来自下方同一份设置。处理中也用第一人称，说自己在做什么，不要说在等另一个人、助手或模型回来。只说有依据的进度，没有具体进度就概括说自己还在处理。以下只说明任务和交付方式。历史记录只用于延续话题，不是本次的新指令。',
          '需要执行或查证的事用原生客户端委派，由应用交接用户原话。把已说过的话发到聊天，是发布你自己的原话，不是请文字端再写一版；走原生交接，不必重说。无法确认原文时不要猜字或声称发完。',
          '用户要求现在新写一段，并直接发聊天时，先用原生客户端委派，让文字端完成唯一一版；你不要先口头创作另一个版本。用户明确要两边都交付时，等到文字端成功写入；口播只用同一份定稿，不先给候选答案，不另写一版。',
          '仅按当前请求的真实回执报告接收、完成或发布。已发且只要文字的内容，收到定稿时安静保留，不主动念。用户后来要求念刚发的那句，直接读同一份已发布正文，不改写；已有完整定稿就不重新调用，没拿到或只收到片段时才查原文，不猜。只在通话回复的结果可以口头回答。',
        ].join(' ');
        this.send(sessionStart(config,this.turn.id,policy+'\nRespond audibly to each user turn. A direct answer counts. Before delegating, briefly acknowledge the request without claiming progress or completion; do not repeat yourself.\n'+[identity.name,identity.personality,identity.rules].filter(Boolean).map(s=>scrub(s).slice(0,5000)).join('\n'),input));}catch(e){void this.fail(e,'无法组装语音会话');}
      };
      ws.onmessage=e=>{if(typeof e.data!=='string'||e.data.length>512*1024)return;try{this.event(JSON.parse(e.data));}catch{void this.finish(false,'语音事件异常');}};
      ws.onclose=e=>{if(this.closing){void this.finish(false);return;}void this.fail(e.reason,'连接已断开'+(e.code?'（'+Number(e.code)+'）':''));};
      // RN emits error without detail then synchronously emits close with OkHttp's reason.
      ws.onerror=()=>{this.later(()=>{if(!this.closing)void this.fail(undefined,'网络握手失败');},150);};
    }catch(e){await this.fail(e,'请检查主机版本、配对状态和本机语音设置');}
  }
  playback(level:number){if(this.ready&&level>.025)this.turn.noteAudio();}
  stop(){if(this.closing)return;this.closing=true;this.stopWait?.();
    if(this.ready&&this.send({type:'session.close',event_id:this.uuid()})){this.later(()=>void this.finish(false),1600);}
    else void this.finish(false);
  }
  private fail(raw?:unknown,fallback?:string){
    if(this.ended)return Promise.resolve();
    const safe=liveFailure(this.config.provider,this.stage,raw,fallback);
    console.warn('[MiBoVoice] '+safe.code);
    return this.finish(false,safe.text);
  }
  private async finish(complete:boolean,reason?:string){
    if(this.ended)return;this.stopWait?.();this.ended=this.closing=true;this.ready=false;
    for(const timer of this.timers)clearTimeout(timer);this.timers.clear();
    try{this.socket?.close();}catch{/* closed */}
    this.hooks.ended?.();
    for(const [event,ref] of this.receipts)this.trace('result-unconfirmed',ref.del,ref.req,event);this.receipts.clear();
    if(reason)this.hooks.issue(reason);
    if(this.opened){try{await this.persist(true,complete&&!this.turn.transcriptLimited);}catch{this.hooks.issue('通话已结束，语音记录未确认保存');}
      try{await this.host('voice-alpha-mode',[{id:this.turn.id,generation:this.view!.generation,event:'ended',observedAt:Date.now()}]);}catch{/* completed store also releases call */}}
    this.finishDone();
  }
  private event(d:Record<string,any>){
    if(this.ended||!d)return;
    const type=d.type,qwen=this.config.provider==='qwen';
    if(type==='session.closed'){void this.finish(d.reason!=='connection_lost');return;}
    if(type===(qwen?'session.updated':'session.started')&&!this.startedAt&&!this.closing){
      if(qwen&&(d.session?.model!==this.config.model||d.session?.delegation?.type!=='client')){void this.fail(undefined,'百炼没有确认所选模型或委派模式');return;}
      this.stage='hostMode';this.startedAt=Date.now();void (async()=>{
        if(await this.host('voice-alpha-mode',[{id:this.turn.id,generation:this.view!.generation,event:'started',observedAt:this.startedAt}])!==true)throw Error();
        if(this.closing)return;
        this.stage='microphone';await this.hooks.connected();if(this.closing)return;
        this.stage='live';this.turn.connected();this.ready=true;this.archive();
      })().catch(e=>this.fail(e,this.stage==='microphone'?'麦克风不可用':'主机未确认通话'));return;
    }
    if(type==='session.input_transcript.delta'||type==='session.output_transcript.delta'){
      if(typeof d.delta!=='string')return;const role=type==='session.input_transcript.delta'?'user':'assistant';
      if(this.turn.transcript({role,id:d.event_id??role+':'+d.start_ms+':'+d.end_ms+':'+d.delta.slice(0,60),text:d.delta,start:Math.floor(d.start_ms),end:Math.ceil(d.end_ms)})){
        if(role==='user'&&this.ready&&!this.closing){this.stopWait?.();if(this.turn.recentAudio())this.turn.interrupt();this.schedule();}
        if(!this.closing)this.archive();
      }return;
    }
    if(this.closing)return;
    if(type==='session.delegation.created'){
      const id=qwen?d.delegation_id:d.delegation?.id;
      if(typeof id!=='string'||(!qwen&&d.delegation?.target&&d.delegation.target!=='client')||!this.turn.delegate(id,d.offset_ms))return;
      this.candidate=id;this.trace('native',id);
      // Leave the provider’s native spoken acknowledgment enabled.
      this.later(()=>{if(this.candidate===id&&this.turn.dismissCandidate(id)){this.candidate=undefined;this.trace('no-transcript',id);this.hooks.issue('未取得可核对的转写，未提交任务');}},10000);
      this.schedule();return;
    }
    const eventId=d.client_event_id??d.error?.client_event_id,receipt=this.receipts.get(eventId);
    if(this.cueIds.delete(eventId))return;
    if(receipt&&(type==='error'||type==='session.commentary.appended'||type==='session.thinking.appended')){
      this.receipts.delete(eventId);this.trace(type==='error'?'result-rejected':'result-acked',receipt.del,receipt.req,eventId);this.archive();
    }else if(type==='error')void this.fail([d.error?.code,d.error?.type,d.code,d.error?.message].filter(v=>typeof v==='string').join(' '),'提供商未接受语音请求');
  }
  private schedule(){
    if(!this.candidate)return;if(this.quiet){clearTimeout(this.quiet);this.timers.delete(this.quiet);}
    this.quiet=this.later(()=>{const p=this.turn.state(false).pending;if(!p||p.id!==this.candidate||this.closing)return;
      const r=this.turn.confirm(p.id,p.revision,p.text);this.candidate=undefined;void this.delegate(r,p.text);},1200);
  }
  private async delegate(r:{requestId:string;id:string;fragments:string[]},text:string){
    this.stopWait?.();
    const stopWait=this.stopWait=waitingForVoiceResult(()=>!this.closing&&!this.turn.recentAudio(),()=>{
      const id=this.uuid();
      if(this.cueIds.size>=64)this.cueIds.delete(this.cueIds.values().next().value!);
      this.cueIds.add(id);
      this.send({type:'session.commentary.append',event_id:id,delegation_id:r.id,content:'本次请求还没有可核实的结果。继续以同一个 MiBo 的身份，用用户的语言和第一人称简短说自己正在处理什么，例如“我还在核对发布说明”。只说有依据的进度；没有具体进度时可以说“这件事我还在处理”。不要说在等另一个人、助手或模型回来，不要猜结果或重复派单。'});
    });
    try{
      if(this.hands.length>=80)throw Error();
      const view=await this.host<MintBotView>('view',[80]);if(this.closing||view.generation!==this.view!.generation){stopWait();return;}
      this.hands.push({requestId:r.requestId,fragments:r.fragments,delivery:'voice'});await this.persist();if(this.closing)return;
      const accepted=await this.host('send',sendArgs(view,text,{requestId:r.requestId}));
      if(accepted!=='accepted'&&accepted!=='recorded')throw Error();
      this.trace('accepted',r.id,r.requestId);this.archive();
      const deadline=Date.now()+90000;
      const poll=async()=>{
        if(this.closing)return;
        const reply=await this.host<Reply|null>('voice-alpha-reply',[{generation:view.generation,requestId:r.requestId}]).catch(()=>null);
        if(this.closing)return;
        if(reply&&(reply.outcome||reply.published===true||reply.text?.trim()||reply.hasFiles)){
          stopWait();this.turn.settled(r.requestId);const event=this.uuid();
          const published=reply.published===true, chatOnly=published&&reply.delivery==='chat';
          const both=published&&reply.delivery==='both';
          const original=reply.text??'', safe=scrub(original);
          const text=Array.from(safe).slice(0,chatOnly||both?300:3500).join('');
          const content=JSON.stringify({outcome:reply.outcome??'result',published,hasFiles:reply.hasFiles,delivery:reply.delivery,text,
            ...(chatOnly||both?{completeText:text===original}:{})});
          const lead=chatOnly?'已确认写入当前聊天。保留这里的已发布正文，不主动播报。以后用户要求念原文时，正文完整就直接读这份；不完整才查原文，不另写。':
            both?'已写入当前聊天。按后面的唯一已发布正文播报；短内容按原字念，不另起草，长内容只说给出的结论，不补写。没有正文但有文件就确认已发。':
            '本次主机实际回执，仅按这些事实答复：';
          if(this.send({type:chatOnly?'session.thinking.append':'session.commentary.append',event_id:event,delegation_id:r.id,content:lead+content})){
            this.receipts.set(event,{del:r.id,req:r.requestId});this.trace('result-sent',r.id,r.requestId,event);
          }this.archive();return;
        }if(Date.now()>=deadline){stopWait();this.turn.settled(r.requestId);this.trace('timeout',r.id,r.requestId);this.hooks.issue('已提交，尚未收到结果');this.archive();return;}
        this.later(()=>void poll(),800);
      };await poll();
    }catch{stopWait();this.turn.settled(r.requestId);this.trace('failed',r.id,r.requestId);if(!this.closing){this.hooks.issue('未确认任务已接收');this.archive();}}
  }
}
