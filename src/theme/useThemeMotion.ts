import { useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, useAnimatedValue } from 'react-native';
import { useReduceMotion } from '../components/useReduceMotion';

type Scheme = 'light' | 'dark';
const edge = (scheme: Scheme) => scheme === 'dark' ? 1 : 0;
const easing = Easing.inOut(Easing.quad);

// Android 状态栏图标只能切换明暗。所有前景在同一对比度阈值切换，避免逐帧重绘列表。
const foregroundSplit = 0.58;
export function useThemeMotion(target: Scheme, ready: boolean) {
  const reduced = useReduceMotion();
  const hydrated = useRef(false);
  const resting = useRef<Scheme | null>(target);
  const progress = useAnimatedValue(edge(target));
  const [visible, setVisible] = useState(target);
  const painted = useRef(target);
  const [running, setRunning] = useState(false);
  const enabled = ready && hydrated.current && !reduced;

  useLayoutEffect(() => {
    if (!enabled) {
      hydrated.current = ready;
      resting.current = target;
      progress.setValue(edge(target));
      painted.current = target;
      setVisible(target);
      setRunning(false);
      return;
    }
    if (resting.current === target) return;
    resting.current = null;
    setRunning(true);
    const fade = Animated.timing(progress, {
      toValue: edge(target), duration: 275, easing, useNativeDriver: true, isInteraction: false,
    });
    let current = true;
    const listener = progress.addListener(({ value }) => {
      const next = value >= foregroundSplit ? 'dark' : 'light';
      if (!current || next === painted.current) return;
      painted.current = next;
      setVisible(next);
    });
    fade.start(({ finished }) => {
      if (!current || !finished) return;
      progress.removeListener(listener);
      current = false;
      resting.current = target;
      painted.current = target;
      setVisible(target);
      setRunning(false);
    });
    return () => {
      if (!current) return;
      current = false;
      progress.removeListener(listener);
      fade.stop();
    };
  }, [enabled, progress, ready, target]);

  return {
    effectiveMode: enabled ? visible : target,
    progress,
    active: enabled && (running || target !== visible),
  };
}
