import type { Character } from '../mibo/portrait';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, AppState, Image, Platform, Pressable, StyleSheet, View, type ViewProps } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';
import { MiBoAvatar } from './MiBoAvatar';
import { waitVignette, type WaitVignette } from '../mibo/pet-wait-vignette';
const standingMaid = require('../../assets/mibo/mibo-idle.png');
export const MIBO_CHAT_PET_HEIGHT = 68;

type Cue = `score:${string}` | 'idle' | 'still' | 'working' | 'wave' | 'catch' | 'wipe';
type Props = { character?: Character; cue: Cue; onPlaying: () => void; onUnavailable: () => void };
const NativePet = Platform.OS === 'android' && requireOptionalNativeModule('MiBoPet')
  ? requireNativeViewManager<Props & ViewProps>('MiBoPet') : null;

export const canRenderPet = !!NativePet;

export function MiBoActor(props: Props) {
  useEffect(() => {
    if (!NativePet) props.onUnavailable();
  }, [props.onUnavailable]);
  return NativePet ? <NativePet key={props.character} {...props} pointerEvents="none" style={StyleSheet.absoluteFill} /> : null;
}

/** A tap can override the displayed pose, never the real host state. */
export function MiBoPreview({ working, onSelect, compact = false, onOpenAppearance, awaitingReply = false }: {
  working: boolean; onSelect?:()=>void; compact?:boolean; awaitingReply?:boolean; onOpenAppearance?:()=>void;
}) {
  const [active, setActive] = useState(AppState.currentState === 'active');
  const [reduce, setReduce] = useState(true);
  const [wave, setWave] = useState(false);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [vignette, setVignette] = useState<WaitVignette>('idle');
  const wait = useRef<ReturnType<typeof waitVignette>>(null);
  useEffect(() => {
    if (!compact) return;
    const scheduler = waitVignette(setVignette);
    wait.current = scheduler;
    return () => { scheduler.dispose(); wait.current = null; };
  }, [compact]);
  useEffect(() => {
    wait.current?.sync(awaitingReply, active && ready && !failed && !reduce, wave);
  }, [active, awaitingReply, compact, failed, ready, reduce, wave]);

  useEffect(() => {
    let current = true;
    const state = AppState.addEventListener('change', next => {
      setActive(next === 'active');
      if (next !== 'active') { setWave(false); setReady(false); }
    });
    const motion = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      current = false;
      if (value) setWave(false);
      setReduce(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (current) setReduce(value); }).catch(() => {});
    return () => { current = false; state.remove(); motion.remove(); };
  }, []);
  useEffect(() => {
    if (!active || failed || ready) return;
    const timeout = setTimeout(() => setFailed(true), 5500);
    return () => clearTimeout(timeout);
  }, [active, failed, ready]);
  useEffect(() => {
    if (!wave) return;
    const timeout = setTimeout(() => setWave(false), 1300);
    return () => clearTimeout(timeout);
  }, [wave]);

  const previewStyle = compact ? styles.compact : styles.preview;
  const fallback = compact ? <Image accessible={false} fadeDuration={0} source={standingMaid}
    resizeMode="contain" style={styles.compactArt} /> : <MiBoAvatar size={52} />;
  if (!NativePet || failed || !active) return compact
    ? <Pressable style={previewStyle} accessibilityRole="button" accessibilityLabel="MiBo 形象" onPress={onOpenAppearance}>{fallback}</Pressable>
    : <MiBoAvatar size={64} onPress={onSelect} />;
  const cue = reduce ? 'still' : wave ? 'wave' : awaitingReply && vignette === 'wiping' ? 'wipe'
    : awaitingReply && vignette === 'rest' ? 'still' : working ? 'working' : 'idle';
  return <Pressable style={previewStyle} accessibilityRole="button" accessibilityLabel={onSelect ? '选择本机形象' : '和 MiBo 挥手'}
    accessibilityHint={onOpenAppearance ? '长按打开形象设置' : undefined} onLongPress={onOpenAppearance}
    accessibilityActions={onOpenAppearance ? [{name:'appearance', label:'打开形象设置'}] : undefined}
    onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'appearance') onOpenAppearance?.(); }}
    disabled={!onSelect && !onOpenAppearance && (!ready || reduce || wave)}
    onPress={onSelect ?? (() => { if (ready && !reduce && !wave) setWave(true); })}>
    {!ready && <View pointerEvents="none" style={styles.icon}>{fallback}</View>}
    <MiBoActor cue={cue} onPlaying={() => setReady(true)} onUnavailable={() => setFailed(true)} />
  </Pressable>;
}

const styles = StyleSheet.create({
  preview: { width: 84, height: 91 },
  compact: { width: 62, height: MIBO_CHAT_PET_HEIGHT },
  compactArt: { width: '100%', height: '100%' },
  icon: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center' },
});
