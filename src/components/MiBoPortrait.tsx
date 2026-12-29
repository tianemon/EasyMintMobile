import { createContext, memo, useContext, useEffect, useMemo, useState } from 'react';
import { Image, Pressable } from 'react-native';
import { File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { mobilePetKey } from '../mibo/mobile-pet';
import { initialAvatar, readAvatar, resolveAvatar, type AvatarPrefs, type Portrait } from '../mibo/portrait';
import type { MintBotStyle } from '../mibo/types';
import { MiBoChatAvatar } from './MiBoChatAvatar';
import { MiBoTabIcon } from './MiBoTabIcon';

export function usePhoneAvatar(deviceId?:string, style?:MintBotStyle) {
  const [saved,setSaved] = useState<{deviceId:string; prefs:AvatarPrefs; motion:boolean}>();
  const [failed,setFailed] = useState(false);
  const [opened,setOpened] = useState<string>();
  useEffect(()=>{
    let active=true;
    setSaved(undefined);setOpened(undefined);setFailed(false);
    if(deviceId)void Promise.all([
      SecureStore.getItemAsync('mibo.avatar.'+deviceId),SecureStore.getItemAsync(mobilePetKey(deviceId)),
    ]).then(([raw,enabled])=>{
      if(!active)return;
      const prefs=readAvatar(raw);
      if(prefs.custom && !new File(Paths.document,prefs.custom).exists){
        prefs.custom=undefined;prefs.useCustom=false;
      }
      setSaved({deviceId,prefs,motion:enabled==='1'});
    }).catch(()=>{if(active)setFailed(true)});
    return ()=>{active=false};
  },[deviceId]);
  const current=saved?.deviceId===deviceId?saved:undefined;
  const prefs=current?.prefs??initialAvatar;
  const motion=current?.motion===true;
  const following=motion&&prefs.follow;
  return useMemo(()=>({
    prefs,motion,following,failed,ready:!!current,
    portrait:resolveAvatar(prefs,motion,style),
    open:current&&!following?()=>setOpened(deviceId):undefined,
    visible:!!current&&opened===deviceId&&!following,
    close:()=>setOpened(undefined),
    setMotion:(value:boolean)=>setSaved(s=>s&&s.deviceId===deviceId?{...s,motion:value}:s),
    async save(next:AvatarPrefs){
      if(!current)throw new Error('无法读取本机偏好');
      await SecureStore.setItemAsync('mibo.avatar.'+deviceId,JSON.stringify(next));
      setSaved(s=>s&&s.deviceId===deviceId?{...s,prefs:next}:s);
    },
  }),[current,deviceId,failed,following,motion,opened,prefs,style]);
}
export const PhoneAvatar=createContext<ReturnType<typeof usePhoneAvatar>|null>(null);

export const PortraitImage=memo(function PortraitImage({id,variant,custom,size}:Portrait & {size:number}){
  if(custom)return <Image source={{uri:new File(Paths.document,custom).uri}} resizeMethod="resize"
    style={{width:size,height:size,borderRadius:size/2}}/>;
  return variant==='svg'?<MiBoTabIcon style={id} size={size} selected={false}/>
    :<MiBoChatAvatar appearance={id} size={size}/>;
});

export function CurrentPortrait({size}:{size:number}){
  const state=useContext(PhoneAvatar)!;
  const image=<PortraitImage {...state.portrait} size={size}/>;
  return state.open?<Pressable accessibilityRole="button" accessibilityLabel="更换头像" hitSlop={6}
    onPress={state.open} style={({pressed})=>({opacity:pressed ? .65 : 1})}>{image}</Pressable>:image;
}
