import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import VoiceRecorder from '../../modules/voice-recorder';
import { useTheme } from '../theme/theme-context';
import { flatEndWidth, flatWavePath, maxPeakSpacing, scrollStepMs, waveHeight, waveformGain, wavePath, waveWidth } from '../voice/dictation-wave';

export function DictationWave() {
  const { colors } = useTheme();
  const [width, setWidth] = useState(waveWidth);
  const path = useRef<Path>(null);
  const reduced = useRef(false);
  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (active) reduced.current = value; });
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reduced.current = value; });
    return () => { active = false; listener.remove(); };
  }, []);
  const clock = useRef({ width, spacing: 0, samples: [] as number[], offset: 0, direction: 1, livePeak: 0, previousTime: 0 });
  useEffect(() => {
    const state = clock.current;
    const spacing = Math.min(maxPeakSpacing, (width - flatEndWidth * 2) / 30);
    state.offset = state.spacing ? state.offset * spacing / state.spacing : 0;
    state.spacing = spacing;
    state.width = width;
    const count = Math.ceil((width - flatEndWidth * 2) / spacing) + 1;
    if (count > state.samples.length) state.samples.unshift(...Array<number>(count - state.samples.length).fill(0));
    else state.samples.splice(0, state.samples.length - count);
    let last = flatWavePath(width);
    let frame = 0;
    const draw = (now: number) => {
      const level = typeof VoiceRecorder.level === 'function' ? VoiceRecorder.level() : 0;
      const elapsed = state.previousTime ? Math.min(50, now - state.previousTime) : 16;
      state.previousTime = now;
      const sample = level > 0.04 ? Math.min(1, level * waveformGain) : 0;
      if (reduced.current) {
        for (let index = 0; index < state.samples.length; index++) state.samples[index] = index % 2 ? -sample : sample;
      } else {
        state.offset += elapsed * spacing / scrollStepMs;
        while (state.offset >= spacing) {
          state.offset -= spacing;
          state.samples.shift();
          state.samples.push(0);
          state.direction = -state.direction;
          state.livePeak = 0;
        }
        state.livePeak = Math.max(state.livePeak, sample);
        state.samples[state.samples.length - 1] = state.direction * state.livePeak;
      }
      const next = state.samples.some(Boolean) ? wavePath(state.samples, state.offset, width, spacing) : flatWavePath(width);
      if (next !== last) path.current?.setNativeProps({ d: next });
      last = next;
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [width]);
  return <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants"
    onLayout={event => setWidth(Math.max(waveWidth, event.nativeEvent.layout.width))} style={styles.wave}>
    <Svg width="100%" height={waveHeight} viewBox={`0 0 ${width} ${waveHeight}`} preserveAspectRatio="none">
      <Path ref={path} d={flatWavePath(width)} fill="none" stroke={colors.textSecondary} strokeWidth={1.25}
        strokeLinecap="round" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
    </Svg>
  </View>;
}

const styles = StyleSheet.create({ wave: { flex: 1, minWidth: 0, alignSelf: 'center', height: waveHeight } });
