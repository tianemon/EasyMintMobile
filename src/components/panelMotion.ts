import { Animated, Easing } from 'react-native';

const enter = Easing.out(Easing.cubic);
const exit = Easing.in(Easing.quad);

export function animatePanel(progress: Animated.Value, open: boolean) {
  return Animated.timing(progress, {
    toValue: open ? 1 : 0, duration: open ? 220 : 180,
    easing: open ? enter : exit, useNativeDriver: true, isInteraction: false,
  });
}

/** 任务、待办和设置共用同一展开曲线，设置只镜像锚点和水平位移。 */
export function panelMotionStyles(progress: Animated.Value, anchor: 'left' | 'right' | 'detail') {
  const fade = (inputRange: number[], outputRange: number[]) =>
    progress.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  const underlay = { opacity: fade([0, 0.58], [1, 0]) };
  const opacity = fade([0.13, 0.95], [0, 1]);
  const panel = anchor === 'detail'
    ? { opacity, transform: [{ translateX: fade([0, 1], [32, 0]) }] }
    : { opacity, transformOrigin: `${anchor} top`, transform: [
        { translateX: fade([0, 1], [anchor === 'left' ? -8 : 8, 0]) },
        { translateY: fade([0, 1], [-10, 0]) },
        { scale: fade([0, 1], [0.9, 1]) },
      ] };
  return { underlay, panel };
}
