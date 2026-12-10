export type MobileVoiceLine={role:'user'|'assistant';text:string;start:number;end?:number};
export function formatVoiceTranscript(fragments:readonly MobileVoiceLine[]):string{
  const turns:MobileVoiceLine[]=[];
  for(const fragment of [...fragments].sort((a,b)=>a.start-b.start||(a.end??a.start)-(b.end??b.start))){
    const previous=turns.at(-1);
    if(previous?.role===fragment.role&&fragment.start<=(previous.end??previous.start)+1000){
      previous.text+=fragment.text;
      previous.end=Math.max(previous.end??previous.start,fragment.end??fragment.start);
    }else turns.push({...fragment});
  }
  return turns.map(line=>{
    const seconds=Math.floor(line.start/1000);
    const stamp=Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0');
    return stamp+' '+(line.role==='user'?'用户':'MiBo')+'：'+line.text;
  }).join('\n');
}
