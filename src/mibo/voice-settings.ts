// 与桌面端独立发布；元数据来自各厂商 Live 会话文档，不套用 Realtime / TTS 名录。
// https://developers.openai.com/api/docs/guides/live-conversations
// https://developers.openai.com/api/reference/resources/live/methods/create
// https://help.aliyun.com/zh/model-studio/qwen-audio-live-client-events
export interface MobileVoiceOption { id:string; name:string; detail:string }
export const mobileVoiceCatalog:Record<"openai"|"qwen",readonly MobileVoiceOption[]>={
  openai:[
    {"id":"bailin","name":"Bailin","detail":"普通话 · 女声"},
    {"id":"tanyang","name":"Tanyang","detail":"普通话 · 男声"},
    {"id":"pearl","name":"Pearl","detail":"英语 · 澳大利亚 · 女声"},
    {"id":"quartz","name":"Quartz","detail":"英语 · 澳大利亚 · 女声"},
    {"id":"ripple","name":"Ripple","detail":"英语 · 澳大利亚 · 男声"},
    {"id":"halo","name":"Halo","detail":"英语 · 英国 · 女声"},
    {"id":"vesper","name":"Vesper","detail":"英语 · 英国 · 男声"},
    {"id":"willow","name":"Willow","detail":"英语 · 爱尔兰 · 女声"},
    {"id":"stone","name":"Stone","detail":"英语 · 爱尔兰 · 男声"},
    {"id":"gleam","name":"Gleam","detail":"英语 · 北美 · 女声"},
    {"id":"meridian","name":"Meridian","detail":"英语 · 北美 · 男声"},
    {"id":"beacon","name":"Beacon","detail":"英语 · 菲律宾 · 男声"},
    {"id":"delta","name":"Delta","detail":"英语 · 美国南部 · 女声"},
    {"id":"cinder","name":"Cinder","detail":"英语 · 美国南部 · 男声"},
    {"id":"bossa","name":"Bossa","detail":"葡萄牙语 · 巴西 · 女声"},
    {"id":"tempo","name":"Tempo","detail":"葡萄牙语 · 巴西 · 男声"},
    {"id":"calandria","name":"Calandria","detail":"西班牙语 · 阿根廷 · 女声"},
    {"id":"compas","name":"Compás","detail":"西班牙语 · 阿根廷 · 男声"},
    {"id":"hornero","name":"Hornero","detail":"西班牙语 · 阿根廷 · 男声"},
    {"id":"luciernaga","name":"Luciérnaga","detail":"西班牙语 · 墨西哥 · 女声"},
    {"id":"destello","name":"Destello","detail":"西班牙语 · 墨西哥 · 男声"},
    {"id":"senda","name":"Senda","detail":"西班牙语 · 西班牙 · 女声"},
    {"id":"lino","name":"Lino","detail":"西班牙语 · 西班牙 · 男声"},
    {"id":"aabha","name":"Aabha","detail":"英语 · 印度 · 女声"},
    {"id":"yomna","name":"Yomna","detail":"阿拉伯语 · 埃及 · 女声"},
    {"id":"nader","name":"Nader","detail":"阿拉伯语 · 埃及 · 男声"},
    {"id":"alloy","name":"Alloy","detail":"地区、性别官方未公布"},
    {"id":"ash","name":"Ash","detail":"地区、性别官方未公布"},
    {"id":"ballad","name":"Ballad","detail":"地区、性别官方未公布"},
    {"id":"cedar","name":"Cedar","detail":"地区、性别官方未公布"},
    {"id":"coral","name":"Coral","detail":"地区、性别官方未公布"},
    {"id":"echo","name":"Echo","detail":"地区、性别官方未公布"},
    {"id":"marin","name":"Marin","detail":"地区、性别官方未公布"},
    {"id":"sage","name":"Sage","detail":"地区、性别官方未公布"},
    {"id":"shimmer","name":"Shimmer","detail":"地区、性别官方未公布"},
    {"id":"verse","name":"Verse","detail":"地区、性别官方未公布"},
    {"id":"nuri","name":"Nuri","detail":"德语 · 地区官方未公布 · 女声"},
    {"id":"juni","name":"Juni","detail":"德语 · 地区官方未公布 · 女声"},
    {"id":"flitz","name":"Flitz","detail":"德语 · 地区官方未公布 · 男声"},
    {"id":"brise","name":"Brise","detail":"法语 · 地区官方未公布 · 女声"},
    {"id":"sillage","name":"Sillage","detail":"法语 · 地区官方未公布 · 男声"},
    {"id":"nira","name":"Nira","detail":"印地语 · 地区官方未公布 · 女声"},
    {"id":"harema","name":"Harema","detail":"日语 · 地区官方未公布 · 女声"},
    {"id":"shida","name":"Shida","detail":"日语 · 地区官方未公布 · 男声"},
    {"id":"noeul","name":"Noeul","detail":"韩语 · 地区官方未公布 · 女声"},
    {"id":"yaz","name":"Yaz","detail":"土耳其语 · 地区官方未公布 · 女声"},
    {"id":"orkun","name":"Orkun","detail":"土耳其语 · 地区官方未公布 · 男声"},
    {"id":"sandeul","name":"Sandeul","detail":"韩语 · 地区官方未公布 · 男声"},
  ],
  qwen:[
    {"id":"zhixia","name":"知夏","detail":"官方推荐 · 地区、性别官方未公布"},
    {"id":"yunshu","name":"云舒","detail":"地区、性别官方未公布"},
    {"id":"xiaoman","name":"小满","detail":"地区、性别官方未公布"},
    {"id":"wanfeng","name":"晚风","detail":"地区、性别官方未公布"},
    {"id":"qingyou","name":"青柚","detail":"地区、性别官方未公布"},
    {"id":"poxiao","name":"破晓","detail":"地区、性别官方未公布"},
    {"id":"maiya","name":"麦芽","detail":"地区、性别官方未公布"},
    {"id":"wulong","name":"乌龙","detail":"地区、性别官方未公布"},
    {"id":"xuesong","name":"雪松","detail":"地区、性别官方未公布"},
  ],
};


export interface CustomVoice { id:string; name:string }
export const isCustomVoiceId=(id:string)=>/^voice_[a-zA-Z0-9_-]+$/.test(id);
export function mobileVoiceOptions(p:LocalVoiceProvider,custom:readonly CustomVoice[]=[]):readonly MobileVoiceOption[]{
  return p==='openai'?[...mobileVoiceCatalog.openai,{id:'default',name:'默认音色',detail:''},...custom.map(v=>({...v,detail:''}))]:mobileVoiceCatalog.qwen;
}

export type LocalVoiceProvider = 'openai'|'qwen';
export const localVoiceModels = {openai:'gpt-live-1.1',qwen:'qwen-audio-4.0-realtime-preview'} as const;
export type LocalVoiceSelection = LocalVoiceProvider|'openai12';
export const voiceSelectionKey=(p:LocalVoiceProvider,model?:string):LocalVoiceSelection=>p==='openai'&&model==='gpt-live-1.2'?'openai12':p;
export interface LocalVoiceProfile { configured:boolean; voice:string; workspaceId?:string }
export interface LocalVoiceSettings { model:string; provider:LocalVoiceProvider; profile:LocalVoiceProfile; customVoices?:CustomVoice[] }
export interface LocalVoiceConnection { provider:LocalVoiceProvider; model:string; apiKey:string; voice:string; workspaceId?:string }
type Store={get:(key:string)=>Promise<string|null>;set:(key:string,value:string)=>Promise<void>;remove:(key:string)=>Promise<void>};
const prefix='easymint.mibo.device-voice.v1.';
const credentialKey=(p:LocalVoiceProvider)=>prefix+p+'.credential';
const voiceKey=(p:LocalVoiceSelection)=>prefix+p+'.voice';
const keyOK=(v:string)=>v.length>=10&&v.length<=512&&/^sk-[A-Za-z0-9_-]+$/.test(v);
const workspaceOK=(v:string)=>v.length<=63&&/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(v);
export function localVoiceCredentialProblem(p:LocalVoiceProvider,apiKey:string,workspaceId:string):string|undefined {
  if(!keyOK(apiKey.trim()))return '请输入完整的 API Key，不要包含空格或换行。';
  if(p==='qwen'&&!workspaceOK(workspaceId.trim()))return '请填写北京地域的工作空间 ID，不是网址。';
}
export function createLocalVoiceStore(store:Store){
  const customKey=prefix+'openai.custom-voices';
  async function customVoices():Promise<CustomVoice[]> {
    const saved=await store.get(customKey);
    if(saved!==null)return JSON.parse(saved);
    // Only an actually selected voice exists on an old installation.
    const id=await store.get(voiceKey('openai'));
    return id&&isCustomVoiceId(id)?[{id,name:id}]:[];
  }
  async function read(p:LocalVoiceProvider,selection:LocalVoiceSelection){
    if(p==='openai'){
      const obsolete=prefix+'openai.transport';
      if(await store.get(obsolete)!==null)await store.remove(obsolete);
    }
    const [raw,selected]=await Promise.all([store.get(credentialKey(p)),store.get(voiceKey(selection))]);
    const id=selected??(selection==='openai12'?await store.get(voiceKey('openai')):null);
    const item=raw?JSON.parse(raw):{};
    const apiKey=typeof item?.apiKey==='string'&&keyOK(item.apiKey)?item.apiKey:'';
    const workspaceId=p==='qwen'&&typeof item?.workspaceId==='string'&&workspaceOK(item.workspaceId)?item.workspaceId:undefined;
    const voice=mobileVoiceOptions(p,p==='openai'?await customVoices():[]).find(v=>v.id===id)?.id??(p==='openai'?'marin':'yunshu');
    return {apiKey,voice,...(workspaceId?{workspaceId}:{})};
  }
  async function active(){
    const saved=await store.get(prefix+'provider');
    const provider:LocalVoiceProvider=saved==='qwen'?'qwen':'openai';
    const model=saved==='openai12'?'gpt-live-1.2':localVoiceModels[provider];
    return {provider,model,selection:voiceSelectionKey(provider,model)};
  }
  return {
    async settings():Promise<LocalVoiceSettings>{
      const {provider,model,selection}=await active(),{apiKey,...profile}=await read(provider,selection);
      return {provider,model,...(provider==='openai'?{customVoices:await customVoices()}:{}),profile:{...profile,configured:!!apiKey&&(provider==='openai'||!!profile.workspaceId)}};
    },
    async connection():Promise<LocalVoiceConnection|null>{
      const {provider,model,selection}=await active(),data=await read(provider,selection);
      if(!data.apiKey||(provider==='qwen'&&!data.workspaceId))return null;
      return {provider,model,...data,voice:data.voice==='default'?'marin':data.voice};
    },
    select:(p:LocalVoiceSelection)=>store.set(prefix+'provider',p),
    saveCredential:async(p:LocalVoiceProvider,key:string,workspace='')=>{
      const problem=localVoiceCredentialProblem(p,key,workspace);
      if(problem)throw new Error(problem);
      await store.set(credentialKey(p),JSON.stringify({apiKey:key.trim(),...(p==='qwen'?{workspaceId:workspace.trim()}:{})}));
    },
    clear:(p:LocalVoiceProvider)=>store.remove(credentialKey(p)),
    saveCustom:async(rawId:string,rawName:string)=>{
      const id=rawId.trim(),name=rawName.trim();
      if(!isCustomVoiceId(id)||!name)throw new Error('名称或音色 ID 无效');
      const voices=await customVoices();
      await store.set(customKey,JSON.stringify([...voices.filter(v=>v.id!==id),{id,name}]));
    },
    removeCustom:async(id:string)=>{
      const items=await customVoices();
      for(const p of ['openai','openai12'] as const)if(await store.get(voiceKey(p))===id)await store.set(voiceKey(p),'marin');
      await store.set(customKey,JSON.stringify(items.filter(v=>v.id!==id)));
    },
    setVoice:async(p:LocalVoiceProvider,id:string)=>{
      const custom=p==='openai'?await customVoices():[];
      if(!mobileVoiceOptions(p,custom).some(v=>v.id===id))throw new Error('所选模型不支持这个音色。');
      if(p==='openai'&&custom.length&&await store.get(customKey)===null)await store.set(customKey,JSON.stringify(custom));
      const {provider,selection}=await active();
      await store.set(voiceKey(provider===p?selection:p),id);
    },
  };
}
// Credentials never enter the paired-host RPC; defer native keychain access until needed.
async function nativeStore(){
  const secure=await import('expo-secure-store'),options={keychainAccessible:secure.WHEN_UNLOCKED_THIS_DEVICE_ONLY};
  return createLocalVoiceStore({get:k=>secure.getItemAsync(k,options),set:(k,v)=>secure.setItemAsync(k,v,options),remove:k=>secure.deleteItemAsync(k,options)});
}
export async function readLocalVoiceConnection(){return (await nativeStore()).connection();}
export async function readLocalVoiceSettings(){return (await nativeStore()).settings();}
export async function selectLocalVoiceProvider(provider:LocalVoiceSelection){return (await nativeStore()).select(provider);}
export async function saveLocalVoiceCredential(provider:LocalVoiceProvider,key:string,workspace?:string){return (await nativeStore()).saveCredential(provider,key,workspace);}
export async function clearLocalVoiceCredential(provider:LocalVoiceProvider){return (await nativeStore()).clear(provider);}
export async function saveLocalVoice(provider:LocalVoiceProvider,voice:string){return (await nativeStore()).setVoice(provider,voice);}
export async function saveCustomVoice(id:string,name:string){return (await nativeStore()).saveCustom(id,name);}
export async function removeCustomVoice(id:string){return (await nativeStore()).removeCustom(id);}
