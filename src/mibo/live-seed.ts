import type {MintBotChatMessage} from './types';

type Role='user'|'assistant';
export type SeedRow={role:Role;text:string;timestamp:number;mirrored?:boolean;canonicalRequestId?:string;callId?:string;start?:number;end?:number};
export const scrub=(s:string)=>s.replace(/(\b(?:password|passwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?token|session[_-]?token|bearer)\b\s*[:=]\s*)(["']?)([^\s"',;{}]{4,})/gi,'$1$2***')
  .replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi,'$1$2:***@').replace(/(?:sk-(?:proj-)?[\w-]{12,}|Bearer\s+[\w.\-]{12,})/gi,'[密钥已隐藏]');

export function buildVoiceSeed(messages:MintBotChatMessage[],rows:SeedRow[]){
  messages=messages.filter(m=>!m.noticeId&&m.text?.trim());
  const canonical=new Set(messages.filter(x=>x.role==='user'&&x.text?.trim()).map(x=>x.requestId));
  const speech:SeedRow[]=[];
  for(const row of rows){
    if(row.mirrored&&row.canonicalRequestId&&canonical.has(row.canonicalRequestId))continue;
    const prev=speech.at(-1);
    if(prev&&prev.callId&&prev.callId===row.callId&&prev.role===row.role&&prev.end!==undefined&&row.start!==undefined&&row.end!==undefined&&
       row.start<=prev.end+1200&&prev.text.length+row.text.length<=2500&&
       !messages.some(m=>m.timestamp>prev.timestamp&&m.timestamp<=row.timestamp)){
      prev.text+=row.text;
      prev.end=Math.max(prev.end,row.end);
    }else speech.push({...row});
  }
  const all=[...messages,...speech].sort((a,b)=>a.timestamp-b.timestamp);
  const result=[];
  for(const row of all){
    const text=scrub(row.text).trim();
    if(!text)continue;
    result.push({role:row.role,content:[{type:row.role==='user'?'input_text':'output_text',text}]});
  }
  return result;
}

const legacyVoiceStartupRounds=20;

// Older hosts do not provide the server-side offline token counter. Use the
// UTF-8 upper bound for OpenAI only, keeping a complete suffix of exchanges.
export function legacyVoiceContinuation(messages:MintBotChatMessage[],rows:SeedRow[],provider:'openai'|'qwen'){
  const dialogue=messages.filter(m=>m.role==='user'||(m.role==='assistant'&&
    (m.replyToRequestId||m.ref?.includes(':voice/'))));
  const input=buildVoiceSeed(dialogue,rows);
  const encoder=provider==='openai'?new TextEncoder():undefined;
  let remaining=8192-128,first=input.length;
  for(let round=0;first>0&&round<legacyVoiceStartupRounds;round++){
    let start=first-1;
    while(start>0&&input[start]!.role==='assistant')start--;
    if(encoder){
      const question=input[start]!;
      remaining-=8+encoder.encode(question.content[0]!.text).length;
      const fits=question.role==='user'&&remaining>=0;
      for(let i=start+1;input.length-start<=127&&i<first&&remaining>=0;i++)remaining-=8+encoder.encode(input[i]!.content[0]!.text).length;
      if(input.length-start>127||remaining<0){
        if(round===0)return {input:fits?[question]:[],partial:true,overflow:true};
        break;
      }
    }
    first=start;
  }
  return {input:input.slice(first),partial:first>0,overflow:false};
}
