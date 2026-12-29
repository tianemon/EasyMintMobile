import type { MintBotStyle } from './types';

export const characters = ['maid','energy','overtime','builder','teacher','catgirl'] as const;
export type Character = typeof characters[number];
export const characterNames: Record<Character,string> = {
  maid:'女仆', energy:'活力', overtime:'加班', builder:'搬砖', teacher:'教师', catgirl:'猫娘',
};
export type Variant = 'color' | 'svg';
export type Portrait = { id:Character; variant:Variant; custom?:string };
export type AvatarPrefs = Portrait & { useCustom:boolean; follow:boolean; followVariant:Variant };
export const initialAvatar:AvatarPrefs = {id:'maid',variant:'svg',useCustom:false,follow:false,followVariant:'color'};

export function character(style?:MintBotStyle):Character {
  if(style==='catgirl-nap')return 'catgirl';
  return characters.find(c=>c===style)??'maid';
}

export function readAvatar(raw:string|null):AvatarPrefs {
  if (!raw) return initialAvatar;
  const value = JSON.parse(raw);
  const custom = typeof value?.custom==='string' && /^mibo-avatar-[a-f0-9-]+\.jpg$/.test(value.custom) ? value.custom : undefined;
  return {id:character(value?.id),variant:value?.variant==='color'?'color':'svg',custom,
    useCustom:!!custom && value?.useCustom===true,follow:value?.follow===true,
    followVariant:value?.followVariant==='svg'?'svg':'color'};
}

// Following never overwrites the separately chosen portrait or its saved photo.
export function resolveAvatar(p:AvatarPrefs, motion:boolean, style?:MintBotStyle):Portrait {
  if(motion && p.follow)return {id:character(style),variant:p.followVariant};
  return {id:p.id,variant:p.variant,custom:p.useCustom?p.custom:undefined};
}

type HostRpc = <T>(host:string,method:string,args:unknown[])=>Promise<T>|undefined;
export async function saveCharacter(rpc:HostRpc, host:string, id:Character, supportsAppearance:boolean, manage:boolean) {
  if(!supportsAppearance && !manage)throw new Error('请更新 MiBo 主机，或使用管理设备更换形象。');
  const saved = supportsAppearance ? await rpc<MintBotStyle>(host,'save-appearance',[{style:id}])
    : (await rpc<{style:MintBotStyle}>(host,'save-profile',[{preferences:{style:id}}]))?.style;
  if(saved!==id)throw new Error('主机未确认形象，请检查连接后重试。');
}
