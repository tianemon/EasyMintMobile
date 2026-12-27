import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, Keyboard, Platform, useAnimatedValue } from 'react-native';
import type { Page } from '../types';
import { bottomTabs } from '../theme/layout';
import type { TabKey } from './BottomTabs';
import { animatePanel, panelMotionStyles } from './panelMotion';
import { useReduceMotion } from './useReduceMotion';

// 底栏的视觉顺序，中间按项目层级展开。忽略不在前台的项目页变化。
const order = ['mibo', 'home', 'projects', 'sessions', 'chat', 'cloud-assets', 'pairing', 'scanner'] as const;
type Route = typeof order[number];
const easing = Easing.out(Easing.cubic);

export function useAppMotion(page: Page, tab: TabKey, pairing: boolean, busy: boolean) {
  const reduced = useReduceMotion();
  const route: Route = page === 'scanner' ? page : pairing ? 'pairing' : tab === 'project' ? page : tab;

  // 短请求沿用项目/会话列表（从聊天返回时已有本项目列表），不闪加载页。扫码/配对不延迟。
  const [held, setHeld] = useState<Route | null>(null);
  useLayoutEffect(() => {
    if (!busy) {
      setHeld(route === 'projects' ? 'projects' : route === 'sessions' || route === 'chat' ? 'sessions' : null);
    } else if (held !== null) {
      const timer = setTimeout(() => setHeld(null), 150);
      return () => clearTimeout(timer);
    }
  }, [busy, held, route]);
  const loading = busy && held !== route && route !== 'scanner';
  // 仅移动当前场景。拖过相邻页时不挂载它，避免未读、录音等副作用。
  const index = bottomTabs.findIndex(item => item.key === tab);
  const tabPosition = useAnimatedValue(index);
  const linked = Platform.OS === 'android' && !pairing && page !== 'scanner' && !loading;
  const lastTab = useRef(tab);
  const last = useRef(route);
  const offset = useAnimatedValue(0);
  useLayoutEffect(() => {
    // 等待页不是导航节点。慢请求完成后，方向仍由出发页决定。
    const from = last.current;
    const changedTab = lastTab.current !== tab;
    lastTab.current = tab;
    if (!loading) last.current = route;
    if (reduced || (linked && changedTab) || (!loading && from === route)) {
      offset.setValue(0);
      return;
    }
    const forward = order.indexOf(route) > order.indexOf(from);
    offset.setValue(loading ? 0.25 : forward ? 1 : -1);
    const anim = Animated.timing(offset, {
      toValue: 0, duration: loading ? 140 : forward ? 220 : 180,
      easing, useNativeDriver: true, isInteraction: false,
    });
    anim.start();
    return () => anim.stop();
  }, [loading, offset, reduced, route, tab, linked]);

  const style = useMemo(() => {
    const pageShift = offset.interpolate({ inputRange: [-1, 1], outputRange: [-22, 22] });
    // 滑块与当前页共用同一原生动画。跨两档时限制位移，避免露出大片空白。
    const translateX = linked && !reduced ? Animated.add(pageShift, tabPosition.interpolate({
      inputRange: [index - 1.25, index, index + 1.25], outputRange: [35, 0, -35], extrapolate: 'clamp',
    })) : pageShift;
    return {
      opacity: Platform.OS === 'android' ? 1 : offset.interpolate({ inputRange: [-1, 0, 1], outputRange: [0.82, 1, 0.82] }),
      transform: [{ translateX }],
    };
  }, [offset, linked, reduced, tabPosition, index]);
  return { loading, style, tabPosition };
}

// 设置是覆盖层。仅明确返回时保留到退场结束；切到扫码或配对时直接卸载。
export function useSettingsMotion(visible: boolean, onClosed: () => void) {
  const reduced = useReduceMotion();
  const [closing, setClosing] = useState(false);
  const progress = useAnimatedValue(0);
  const close = useCallback(() => {
    Keyboard.dismiss();
    if (!visible || reduced) onClosed();
    else setClosing(true);
  }, [visible, reduced, onClosed]);

  useLayoutEffect(() => {
    if (!visible || reduced) {
      progress.setValue(visible ? 1 : 0);
      if (closing) {
        setClosing(false);
        if (visible) onClosed();
      }
      return;
    }
    const anim = animatePanel(progress, !closing);
    anim.start(({ finished }) => {
      if (finished && closing) {
        setClosing(false);
        onClosed();
      }
    });
    return () => anim.stop();
  }, [visible, closing, onClosed, progress, reduced]);

  const { panel, underlay } = useMemo(() => panelMotionStyles(progress, 'right'), [progress]);
  return { close, closing, style: panel, underlay };
}
