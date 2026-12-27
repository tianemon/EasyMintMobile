import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { Animated } from 'react-native';

/** 底栏与外观共用按压弹簧。静止选区在文字下方，只有按住和回弹时才挂载透镜。 */
export function useLiquidPress(reducedMotion: RefObject<boolean>) {
  const held = useRef(false);
  const [lensVisible, setLensVisible] = useState(false);
  const lift = useMemo(() => new Animated.Value(0), []);
  const setHeld = useMemo(() => (down: boolean) => {
    if (held.current === down) return;
    held.current = down;
    if (reducedMotion.current) {
      lift.setValue(down ? 1 : 0);
      setLensVisible(down);
      return;
    }
    if (down) setLensVisible(true);
    Animated.spring(lift, {
      toValue: down ? 1 : 0, stiffness: 370, damping: 29, mass: 0.83, useNativeDriver: true, isInteraction: false,
    }).start(({ finished }) => {
      // 折射作用在图标层，收回后卸载透镜才能彻底解除原生效果。
      if (finished && !down && !held.current) setLensVisible(false);
    });
  }, [lift, reducedMotion]);
  const restOpacity = lift.interpolate({ inputRange: [0, 0.7], outputRange: [1, 0], extrapolate: 'clamp' });
  useEffect(() => () => lift.stopAnimation(), [lift]);
  return { setHeld, lensVisible, lift, restOpacity };
}
