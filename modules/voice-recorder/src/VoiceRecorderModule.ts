import { type NativeModule, requireNativeModule } from 'expo-modules-core';

/** 一段录好的语音：`uri` 是缓存目录里的 WAV（16kHz 单声道 16bit）。 */
export type VoiceRecording = { uri: string; bytes: number; seconds: number };

declare class VoiceRecorderModule extends NativeModule<{
  liveStopped:(event:{id:string})=>void;
  liveToggleMute:(event:{id:string})=>void;
  liveSpeaker:(event:{speaker:boolean})=>void;
}> {
  backgroundCallEnabled(): Promise<boolean>;
  setBackgroundCallEnabled(enabled:boolean): Promise<void>;
  prepareLive(id:string, background:boolean, avatar:string, x:number, y:number, size:number): Promise<void>;
  setLiveMuteState(id:string, muted:boolean): Promise<void>;
  startRtcRoute(id:string): Promise<void>;
  stopLive(id:string): Promise<void>;
  toggleLiveSpeaker(): Promise<boolean | null>;
  /** 开始录音；没有 RECORD_AUDIO 权限会以 `E_VOICE_PERMISSION` 拒绝。 */
  start(): Promise<void>;
  level(): number;
  /** 停止并补上 WAV 头；没在录音会以 `E_VOICE_IDLE` 拒绝。 */
  stop(): Promise<VoiceRecording>;
  /** 停止并删掉录音文件。 */
  cancel(): Promise<void>;
}

export default requireNativeModule<VoiceRecorderModule>('VoiceRecorder');
