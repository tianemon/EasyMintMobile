import type {MintBotChatMessage} from './types';

type Role='user'|'assistant';
export type SeedRow={role:Role;text:string;timestamp:number;mirrored?:boolean;canonicalRequestId?:string;callId?:string;start?:number;end?:number};
export const scrub=(s:string)=>s.replace(/(\b(?:password|passwd|secret|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?token|session[_-]?token|bearer)\b\s*[:=]\s*)(["']?)([^\s"',;{}]{4,})/gi,'$1$2***')
  .replace(/([a-z][a-z0-9+.-]*:\/\/)([^/\s:@]+):([^/\s@]+)@/gi,'$1$2:***@').replace(/(?:sk-(?:proj-)?[\w-]{12,}|Bearer\s+[\w.\-]{12,})/gi,'[密钥已隐藏]');

const encoder=new TextEncoder();
const bytes=(text:string)=>encoder.encode(text).length;
function clip(text:string,limit:number,reverse=false){
  const chars=Array.from(text);
  if(reverse)chars.reverse();
  const result=[];
  let used=0;
  for(const ch of chars){
    const size=bytes(ch);
    if(used+size>limit)break;
    result.push(ch);used+=size;
  }
  return (reverse?result.reverse():result).join('');
}
const elided='\n[中间部分超出实时语音的启动预算，未载入]\n';
// GPT-Live startup input accepts at most 8192 tokens. Leave 992 estimated
// tokens for the boundary and counting variance; the wire byte cap is separate.
// This portable offline estimate is not the provider's exact tokenizer.
const historyUnits=(8192-992)*4, historyBytes=20_000, messageUnits=1800*4, itemUnits=16*4;
function weight(ch: string) {
  const cp=ch.codePointAt(0)!;
  if(cp<128) return /[A-Za-z0-9 ]/.test(ch)?2:4;
  if(cp>=0x4e00&&cp<=0x9fff) return 5;
  return cp>0xffff?16:8;
}
function units(text:string){
  let sum=0;
  for(const ch of text)sum+=weight(ch);
  return sum;
}
function historyClip(text:string,limit:number,byteLimit:number,reverse=false){
  const chars=Array.from(text);
  if(reverse)chars.reverse();
  let spent=0,used=0;
  const out:string[]=[];
  for(const ch of chars){
    const w=weight(ch),b=bytes(ch);
    if(spent+w>limit||used+b>byteLimit)break;
    out.push(ch);spent+=w;used+=b;
  }
  if(reverse)out.reverse();
  return out.join("");
}
function historyEdges(text:string,limit:number,byteLimit:number){
  if(units(text)<=limit&&bytes(text)<=byteLimit)return text;
  const room=limit-units(elided),roomBytes=byteLimit-bytes(elided);
  if(room<=0||roomBytes<=0)return historyClip(text,limit,byteLimit);
  const tail=Math.floor(room*.4),tailBytes=Math.floor(roomBytes*.4);
  return historyClip(text,room-tail,roomBytes-tailBytes)+elided+historyClip(text,tail,tailBytes,true);
}
export function excerpt(text:string,limit:number){
  const safe=scrub(text);
  return bytes(safe)<=limit?safe:clip(safe,limit-3)+'…';
}
export function buildVoiceSeed(messages:MintBotChatMessage[],rows:SeedRow[]){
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
  const chat=messages.map(m=>{
    const images=m.imageCount??0;
    const documents=m.role==='assistant'?(m.files?.length??0):(m.attachedFileNames?.length??0);
    const attachment=[images?`图${images}`:'',documents?`文件${documents}`:''].filter(Boolean).join('/');
    const tag=[m.noticeId?'[回报]':'',attachment?`[附件:${attachment}]`:m.attachments?'[附件]':''].filter(Boolean).join('');
    return {...m, tag};
  });
  const all=[...chat,...speech.map(row=>({...row,tag:''}))].filter(x=>x.text?.trim()||x.tag.includes('[附件')).sort((a,b)=>a.timestamp-b.timestamp);
  const questions=new Map(chat.filter(x=>x.role==='user'&&x.requestId&&x.text?.trim()).map(x=>[x.requestId,x]));
  let anchors:typeof chat=[];
  for(let i=chat.length-1;i>=0;i--){
    const reply=chat[i];
    if(reply.role!=='assistant'||reply.noticeId||!reply.replyToRequestId||!reply.text?.trim())continue;
    const question=questions.get(reply.replyToRequestId);
    if(question&&question.timestamp<=reply.timestamp){anchors=[reply,question];break;}
  }
  const anchorIndices=new Set(anchors.map(x=>all.indexOf(x)));
  const order=[...anchorIndices,...all.map((_,i)=>i).reverse().filter(i=>!anchorIndices.has(i))];
  const result=[];
  let remaining=historyUnits,remainingBytes=historyBytes;
  for(const i of order){
    if(remaining<=itemUnits||remainingBytes<=0||result.length===56)break;
    const row=all[i];
    const tag=row.tag?row.tag+" ":"";
    const limit=Math.min(remaining-itemUnits,messageUnits)-units(tag);
    if(limit<=0||bytes(tag)>remainingBytes)continue;
    const text=(tag+historyEdges(scrub(row.text).trim(),limit,remainingBytes-bytes(tag))).trim();
    if(!text)continue;
    remaining-=units(text)+itemUnits;
    remainingBytes-=bytes(text);
    result.push({i,role:row.role,content:[{type:row.role==='user'?'input_text':'output_text',text}]});
  }
  return result.sort((a,b)=>a.i-b.i).map(({role,content})=>({role,content}));
}
