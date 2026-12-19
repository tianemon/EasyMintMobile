import { useLayoutEffect, useRef, useState } from 'react';
import { Animated, Easing, useAnimatedValue } from 'react-native';
import { useReduceMotion } from '../components/useReduceMotion';

type Scheme = 'light' | 'dark';
const edge = (scheme: Scheme) => scheme === 'dark' ? 1 : 0;
const easing = Easing.inOut(Easing.quad);

/** Keep the global palette fixed until the native settings animation finishes. */
export function useThemeMotion(target: Scheme, ready: boolean) {
  const reduced = useReduceMotion();
  const hydrated = useRef(false);
  const resting = useRef<Scheme | null>(target);
  const progress = useAnimatedValue(edge(target));
  const [visible, setVisible] = useState(target);
  const [running, setRunning] = useState(false);
  const enabled = ready && hydrated.current && !reduced;

  useLayoutEffect(() => {
    if (!enabled) {
      hydrated.current = ready;
      resting.current = target;
      progress.setValue(edge(target));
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
    fade.start(({ finished }) => {
      if (!current || !finished) return;
      resting.current = target;
      setVisible(target);
      setRunning(false);
    });
    return () => { current = false; fade.stop(); };
  }, [enabled, progress, ready, target]);

  return {
    effectiveMode: enabled ? visible : target,
    progress,
    active: enabled && (running || target !== visible),
  };
}
