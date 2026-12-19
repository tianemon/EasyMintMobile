import { useLayoutEffect, useMemo, useState } from 'react';
import { Animated } from 'react-native';
import { animatePanel, panelMotionStyles } from '../components/panelMotion';
import { useReduceMotion } from '../components/useReduceMotion';

/** 两个左上入口共用同一锚点。只有任务列表下钻到详情时，才沿水平方向进退。 */
export function useMiBoPanel<T>(value: T | undefined, direction: 'corner' | 'detail') {
  const reduced = useReduceMotion();
  const open = value !== undefined;
  const [progress] = useState(() => new Animated.Value(0));
  const [retained, retain] = useState(value);
  const [settledOpen, setSettledOpen] = useState(false);

  // 返回后仅保留出场画面；刷新详情不重新播放入场，也不覆盖新打开的页。
  useLayoutEffect(() => { if (value !== undefined) retain(value); }, [value]);
  const present = open || retained !== undefined;
  useLayoutEffect(() => {
    if (!present) return;
    const target = open ? 1 : 0;
    if (reduced) {
      progress.setValue(target);
      setSettledOpen(open);
      if (!open) retain(undefined);
      return;
    }
    let current = true;
    const motion = animatePanel(progress, open);
    motion.start(({ finished }) => {
      if (!finished || !current) return;
      setSettledOpen(open);
      if (!open) retain(undefined);
    });
    return () => { current = false; motion.stop(); };
  }, [open, present, progress, reduced]);

  const styles = useMemo(() => panelMotionStyles(progress, direction === 'corner' ? 'left' : 'detail'), [direction, progress]);
  return { ...styles, displayed: value ?? retained, showUnderlay: !open || !settledOpen };
}
