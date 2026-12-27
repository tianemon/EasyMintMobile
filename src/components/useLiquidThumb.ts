import { useEffect, useRef } from 'react';
import { AccessibilityInfo, Animated } from 'react-native';
import { advanceJelly, jellyScale, jellyStrength, jellyTurnCarry } from '../theme/appearance-jelly';

/** 主题和底栏共用同一组形变、转向保持与释放回弹。形变不参与分页位置计算。 */
export function useLiquidThumb(width: number, height: number, trackHeight: number) {
  const squeeze = useRef(new Animated.Value(0)).current;
  const shape = useRef({
    value: 0, velocity: 0, target: 0, peak: 0, peakAt: 0, moveTime: 0, frameTime: 0, frame: 0, dragging: false,
  }).current;
  const reducedMotion = useRef(false);
  useEffect(() => {
    let mounted = true;
    void AccessibilityInfo.isReduceMotionEnabled().then(value => { if (mounted) reducedMotion.current = value; });
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => { reducedMotion.current = value; });
    return () => {
      mounted = false;
      subscription.remove();
      cancelAnimationFrame(shape.frame);
      shape.frame = 0;
    };
  }, [shape]);
  const animateShape = () => {
    if (shape.frame) return;
    shape.frameTime = performance.now();
    const tick = () => {
      const now = performance.now();
      const target = shape.dragging && now - shape.moveTime < 125 && !reducedMotion.current
        ? Math.max(shape.target, jellyTurnCarry(shape.peak, now - shape.peakAt))
        : 0;
      const elapsed = now - shape.frameTime;
      shape.frameTime = now;
      const next = advanceJelly(shape.value, shape.velocity, target, elapsed, shape.dragging);
      shape.value = next.value;
      shape.velocity = next.velocity;
      if (target === 0 && Math.abs(shape.value) < 0.001 && Math.abs(shape.velocity) < 0.015) {
        shape.value = shape.velocity = shape.frame = 0;
        squeeze.setValue(0);
        return;
      }
      squeeze.setValue(shape.value);
      shape.frame = requestAnimationFrame(tick);
    };
    shape.frame = requestAnimationFrame(tick);
  };
  const resetShape = () => {
    shape.dragging = false;
    shape.target = shape.peak = 0;
    animateShape();
  };
  const begin = () => {
    shape.dragging = true;
    shape.target = shape.peak = 0;
  };
  const move = (vx: number) => {
    shape.target = reducedMotion.current ? 0 : jellyStrength(vx);
    shape.moveTime = performance.now();
    if (shape.target >= jellyTurnCarry(shape.peak, shape.moveTime - shape.peakAt)) {
      shape.peak = shape.target;
      shape.peakAt = shape.moveTime;
    }
    animateShape();
  };
  const squashed = jellyScale(width, height, trackHeight);
  const scaleX = squeeze.interpolate({ inputRange: [-0.24, 0, 1], outputRange: [1.11, 1, squashed.x], extrapolate: 'clamp' });
  const scaleY = squeeze.interpolate({ inputRange: [-0.24, 0, 1], outputRange: [0.88, 1, squashed.y], extrapolate: 'clamp' });

  return { begin, move, end: resetShape, scaleX, scaleY, reducedMotion };
}
