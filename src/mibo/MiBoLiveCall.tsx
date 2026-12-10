import { uiCopy } from '../components/ui-copy';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Alert, AppState, PermissionsAndroid, Platform, Pressable, View, useWindowDimensions } from 'react-native';
import { Text } from '../components/Typography';
import Svg, { G, Path, Rect } from 'react-native-svg';
import { requireOptionalNativeModule } from 'expo-modules-core';
import Recorder from '../../modules/voice-recorder';
import { HEADER_ACTION_ICON_SIZE, HeaderAction } from '../components/Header';
import { nativeMiBoAvatar } from '../components/MiBoAvatar';
import type { MintBotStyle } from './types';
import { useTheme } from '../theme/theme-context';
import { callColors, radius } from '../theme/tokens';
import {randomUUID} from 'expo-crypto';
import { DirectCall } from './live-direct';
import { rtcControl } from './live-rtc';
import { endpoint } from './live-wire';
import type {LiveSocket} from './live-direct';
import { readLocalVoiceConnection } from './voice-settings';
import { createRtcPlaybackLevel, createVoiceMeter } from './voice-meter';
import { MiBoCallWave } from './MiBoCallWave';
import { callPanelHorizontalPadding, callTimerLayout } from './call-timer-layout';

type Rpc = <T>(method: string,args?: unknown[]) => Promise<T> | undefined;
type Active={id:string;connection:DirectCall;capturing:boolean;muted:boolean;rtc?:ReturnType<typeof rtcControl>};
const phone='M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384';
const clock=(sec:number)=>Math.floor(sec/60).toString().padStart(2,'0')+':'+(sec%60).toString().padStart(2,'0');


const speakerPaths=['M11 5 6 9H3v6h3l5 4V5z','M15.54 8.46a5 5 0 0 1 0 7.07','M19.07 4.93a10 10 0 0 1 0 14.14'];
const mutePaths=['M12 19v3','M15 9.34V5a3 3 0 0 0-5.68-1.33','M16.95 16.95A7 7 0 0 1 5 12v-2','M18.89 13.23A7 7 0 0 0 19 12v-2','m2 2 20 20','M9 9v3a3 3 0 0 0 5.12 2.12'];

export function MiBoLiveCall({rpc,visible,canCall,openSettings,avatarStyle,render}:{rpc:Rpc;visible:boolean;canCall:boolean;openSettings?:()=>void;avatarStyle?:MintBotStyle;render:(action?:ReactNode,panel?:ReactNode)=>ReactNode}){
  const {colors}=useTheme();
  const {fontScale}=useWindowDimensions();
  const {timerWidth,panelWidth}=callTimerLayout(fontScale);
  const [state,setState]=useState<'idle'|'connecting'|'connected'|'finishing'>('idle');
  const [seconds,setSeconds]=useState(0);
  const [muted,setMuted]=useState(false);
  const [speaker,setSpeaker]=useState(false);
  const [routeIssue,setRouteIssue]=useState("");
  const switchingSpeaker=useRef(false);
  const meter=useMemo(createVoiceMeter,[]);
  const [callIssue,setCallIssue]=useState("");
  const current=useRef<Active|undefined>(undefined);
  const gone=useRef(false),dialing=useRef(false),epoch=useRef(0);
  const foregroundOnly=useRef(false);
  function stop(){
    epoch.current++;
    const call=current.current;
    if(!call){if(!gone.current)setState('idle');return;}
    call.capturing=false;call.rtc?.mute(true);
    void Recorder.stopLive(call.id).catch(()=>{});
    call.connection.stop();
    if(!gone.current)setState('finishing');
  }
  useEffect(()=>{
    gone.current=false;
    return()=>{gone.current=true;stop();};
  },[rpc]);
  useEffect(()=>{if(!canCall)stop();},[canCall]);
  useEffect(()=>{
    const listener=AppState.addEventListener('change',next=>{
      if(next==='background'&&foregroundOnly.current)stop();
    });
    return()=>listener.remove();
  },[]);
  async function start(){
    if(dialing.current||current.current)return;
    const originalEpoch=epoch.current;dialing.current=true;setState('connecting');setSeconds(0);setCallIssue('');setRouteIssue('');meter.reset();setMuted(false);setSpeaker(false);
    let releaseCall:(()=>Promise<void>)|undefined;
    try{
      if(Platform.OS!=='android'||!requireOptionalNativeModule('VoiceRecorder'))throw Error('此 Android 版本未包含语音模块');
      if(!canCall)throw Error('请先连接已配对的 MiBo 主机');
      const config=await readLocalVoiceConnection();
      if(epoch.current!==originalEpoch||gone.current)return;
      if(!config){Alert.alert('本机未配置语音服务','请在这台手机配置 OpenAI 或千问语音密钥',[{text:'取消'},{text:'MiBo 设置',onPress:openSettings}]);return;}
      const permission=await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      if(epoch.current!==originalEpoch||gone.current)return;
      if(permission!=='granted')throw Error('请允许使用麦克风');
      if(gone.current||originalEpoch!==epoch.current||AppState.currentState!=='active')return;
      const background=await Recorder.backgroundCallEnabled();
      if(gone.current||originalEpoch!==epoch.current||AppState.currentState!=='active')return;
      foregroundOnly.current=!background;
      const dial=epoch.current,id=randomUUID();
      const stopped=Recorder.addListener('liveStopped',event=>{if(event.id===id)stop();});
      const muteControl=Recorder.addListener('liveToggleMute',event=>{if(event.id===id)toggleMute();});
      releaseCall=async()=>{stopped.remove();muteControl.remove();await Recorder.stopLive(id).catch(()=>{});};
      const avatar=background?nativeMiBoAvatar(avatarStyle):{resource:'',x:0,y:0,crop:0};
      await Recorder.prepareLive(id,background,avatar.resource,avatar.x,avatar.y,avatar.crop);
      if(epoch.current!==dial||gone.current)return;
      let started:number|undefined,issue='';
      const readLevel=createRtcPlaybackLevel();
      const webrtc=require('react-native-webrtc') as typeof import('react-native-webrtc');
      const call:Active={id,capturing:false,muted:false,connection:new DirectCall(rpc,config,{
        connected:async()=>{if(epoch.current!==dial||gone.current)throw Error();
          if(epoch.current!==dial||gone.current){await Recorder.stopLive(id);throw Error();}
          call.capturing=true;started=performance.now();setState('connected');
          if(background)void Recorder.setLiveMuteState(id,call.muted).catch(()=>{});},
        ended:()=>{call.capturing=false;void Recorder.stopLive(id).catch(()=>{});if(!gone.current)setState('finishing');},
        issue:message=>{issue=message;if(!gone.current)setCallIssue(message);},
      },randomUUID,cfg=>{
        const Signaling=WebSocket as unknown as new(url:string,protocols:undefined,options:{headers:{Authorization:string}})=>LiveSocket;
        const signal=cfg.provider==='qwen'?new Signaling(endpoint(cfg),undefined,{headers:{Authorization:'Bearer '+cfg.apiKey}}):undefined;
        return call.rtc=rtcControl(cfg.apiKey,{peer:()=>new webrtc.RTCPeerConnection({iceServers:[]}),mic:()=>webrtc.mediaDevices.getUserMedia({audio:true,video:false}),fetch},
          reports=>{const level=readLevel(reports);meter.sample(level,performance.now());call.connection.playback(level);},signal);
      })};
      current.current=call;
      const route=Recorder.addListener('liveSpeaker',event=>{if(current.current===call&&epoch.current===dial&&!gone.current)setSpeaker(event.speaker);});
      const timer=setInterval(()=>{if(started&&!gone.current)setSeconds(Math.floor((performance.now()-started)/1000));},500);
      try{
        // 先订阅，再启动原生路由；RTC 会同步上报 Android 已选的设备。
        await Recorder.startRtcRoute(id);if(epoch.current!==dial||gone.current)return;
        await call.connection.start();await call.connection.done;
      }
      finally{clearInterval(timer);route.remove();current.current=undefined;await releaseCall();releaseCall=undefined;}
      if(issue&&!gone.current&&AppState.currentState==='active')Alert.alert('语音通话',uiCopy(issue));
    }catch(error){if(epoch.current===originalEpoch&&!gone.current)Alert.alert('语音通话',uiCopy(error instanceof Error?error.message:'无法开始通话'));}
    finally{await releaseCall?.();foregroundOnly.current=false;dialing.current=false;if(!gone.current)setState('idle');}
  }
  function toggleMute(){
    const call=current.current;
    if(!call||!call.capturing)return;
    const next=!call.muted;
    call.rtc?.mute(next);
    call.muted=next;
    setMuted(next);
    if(!foregroundOnly.current)void Recorder.setLiveMuteState(call.id,next).catch(()=>{});
  }
  async function toggleSpeaker(){
    const call=current.current;
    if(!call?.capturing||switchingSpeaker.current)return;
    switchingSpeaker.current=true;
    try{
      const changed=await Recorder.toggleLiveSpeaker().catch(()=>null);
      if(current.current!==call||!call.capturing||gone.current)return;
      setRouteIssue(changed===null?'当前无法切换音频输出':'');
      if(changed!==null)setSpeaker(changed);
    }finally{switchingSpeaker.current=false;}
  }
  if(!visible||Platform.OS!=='android')return render();
  const live=state!=='idle';
  const idleIcon = (color: string) => <Svg width={HEADER_ACTION_ICON_SIZE} height={HEADER_ACTION_ICON_SIZE} viewBox="0 0 24 24" fill="none"
      stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <Path d={phone} />
    </Svg>;
  const action=<HeaderAction label={live?'挂断':'全双工语音'} onPress={live?stop:()=>void start()}
    chatIcon={live ? undefined : idleIcon}>
    {live ? <Svg width={30} height={30} viewBox="0 0 28 28">
      <Rect x={0} y={0} width={28} height={28} rx={9} ry={9} fill={colors.danger} />
      <G transform="translate(14 14) scale(0.54) rotate(135) translate(-12 -12)">
        <Path d={phone} fill="none" stroke={callColors.active} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" />
      </G>
    </Svg> : null}
  </HeaderAction>;
  const panel=state==='connecting'?<View accessibilityRole="progressbar" accessibilityLabel="连接中" accessibilityLiveRegion="polite"
    style={{alignSelf:'flex-end',marginRight:3,width:panelWidth,minHeight:40,borderRadius:radius.lg,backgroundColor:callColors.panel,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:8}}>
    <ActivityIndicator size="small" color={callColors.wave}/><Text style={{fontSize:12,color:callColors.wave}}>连接中</Text>
  </View>:state==='connected'?<View pointerEvents="box-none"
    style={{alignSelf:'flex-end',marginRight:3,width:panelWidth,borderRadius:radius.lg,backgroundColor:callColors.panel,paddingHorizontal:callPanelHorizontalPadding,paddingBottom:(callIssue||routeIssue)?5:0}}>
    <View pointerEvents="box-none" style={{marginVertical:-1}}>
    <MiBoCallWave meter={meter} active={state==='connected'} />
    <View pointerEvents="box-none" style={{marginTop:-12,flexDirection:'row',alignItems:'center',justifyContent:'center'}}>
      <Pressable accessibilityRole="togglebutton" accessibilityState={{checked:muted,disabled:state!=='connected'}}
        accessibilityLabel={muted?'取消麦克风静音':'麦克风静音'} disabled={state!=='connected'} onPress={toggleMute} hitSlop={{top:4,bottom:4}}
        style={{width:48,height:40,alignItems:'center',justifyContent:'center'}}>
        <View pointerEvents="none" style={{width:30,height:30,borderRadius:radius.lg,alignItems:'center',justifyContent:'center',backgroundColor:muted?callColors.pressed:undefined}}>
          <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={muted?callColors.active:callColors.idle}
            strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{mutePaths.map(d=><Path key={d} d={d}/>)}</Svg>
        </View>
      </Pressable>
      <Text accessible accessibilityLabel={'通话时长 '+clock(seconds)} numberOfLines={1}
        maxFontSizeMultiplier={1.6} adjustsFontSizeToFit minimumFontScale={0.65}
        style={{width:timerWidth,textAlign:'center',fontSize:12,color:callColors.wave,fontVariant:['tabular-nums']}}>{clock(seconds)}</Text>
      <Pressable accessibilityRole="togglebutton" accessibilityState={{checked:speaker,disabled:state!=='connected'}}
        accessibilityLabel={speaker?'切换到听筒':'切换到扬声器'} disabled={state!=='connected'} onPress={()=>void toggleSpeaker()} hitSlop={{top:4,bottom:4}}
        style={{width:48,height:40,alignItems:'center',justifyContent:'center'}}>
        <View pointerEvents="none" style={{width:30,height:30,borderRadius:radius.lg,alignItems:'center',justifyContent:'center',backgroundColor:speaker?callColors.pressed:undefined}}>
          <Svg width={19} height={19} viewBox="0 0 24 24" fill="none" stroke={speaker?callColors.active:callColors.idle}
            strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">{speakerPaths.map(d=><Path key={d} d={d}/>)}</Svg>
        </View>
      </Pressable>
    </View>
    {!!(callIssue||routeIssue)&&<Text style={{color:callColors.wave,fontSize:10,textAlign:'center'}} accessibilityLiveRegion="polite">{callIssue||routeIssue}</Text>}
    </View>
  </View>:null;
  return render(action,panel);
}
