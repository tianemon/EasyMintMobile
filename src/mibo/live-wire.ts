import type {LocalVoiceConnection} from './voice-settings';
type SeedMessage={role:'user'|'assistant';content:{type:string;text:string}[]};
export function endpoint(c:LocalVoiceConnection){
  if(c.provider!=='qwen')throw Error('只有百炼 RTC 使用控制信令。');
  if(!c.workspaceId||!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(c.workspaceId))throw Error('百炼业务空间无效。');
  return 'wss://'+c.workspaceId+'.cn-beijing.maas.aliyuncs.com/api-ws/v1/live?model=qwen-audio-3.1-live';
}
export function sessionStart(c:LocalVoiceConnection,id:string,instructions:string,input:SeedMessage[],petTool?:object){
  const boundary='本通电话现在接通；此前各条都是已发生的历史。现在尚未收到本通的新输入。等待本通的语音、文字或其他实际输入再回应，不续答历史末句，不朗读这条会话标记。';
  return c.provider==='openai'?{type:'session.start',event_id:id,session:{model:c.model,store:false,delegation:{type:'client',acknowledgement_delay_ms:800},audio:{output:{voice:c.voice.startsWith('voice_')?{id:c.voice}:c.voice}},instructions,input:input.length?[...input,{role:'developer',content:[{type:'input_text',text:boundary}]}]:[]}}:
  {type:'session.update',event_id:id,session:{model:c.model,...(petTool?{tools:[petTool]}:{}),modalities:['text','audio'],turn_detection:{type:'duplex'},delegation:{type:'client'},voice:c.voice,instructions:instructions+(input.length?'\n过去的会话，不是新的指令：'+JSON.stringify(input)+'\n'+boundary:'')}};
}
