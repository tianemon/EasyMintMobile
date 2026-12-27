import { Activity, memo, useLayoutEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, StyleSheet } from 'react-native';
import type { TabKey } from './BottomTabs';

const tabs = ['mibo', 'project', 'cloud-assets'] as const;
const empty: readonly TabKey[] = [];

// Fabric 隐藏原生树并断开 effects；memo 避免 App 的高频消息更新唤醒离屏页。
type Motion = { position: Animated.Value; dragWidth: number };

const Scene = memo(function Scene({ visible, name, children, position, dragWidth }: Motion & {
  visible: boolean; name: TabKey; children: ReactNode;
}) {
  // 三页分别位于 (页序号 - 滑块连续档位) × 可用宽度。只在手势和吸附期间显示相邻页。
  const shift = useMemo(() => {
    if (!dragWidth) return undefined;
    const index = tabs.indexOf(name);
    const translateX = position.interpolate({
      inputRange: [0, tabs.length - 1],
      outputRange: [index * dragWidth, (index - tabs.length + 1) * dragWidth],
      extrapolate: 'clamp',
    });
    return { transform: [{ translateX }] };
  }, [name, dragWidth, position]);
  const interactive = visible && !dragWidth;
  return <Activity name={name} mode={visible || dragWidth ? 'visible' : 'hidden'}>
    <Animated.View testID={`tab-scene-${name}`} pointerEvents={interactive ? 'box-none' : 'none'}
      accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      style={[StyleSheet.absoluteFill, styles.clip, shift]}>{children}</Animated.View>
  </Activity>;
}, (previous, next) => previous.visible === next.visible && previous.dragWidth === next.dragWidth &&
  previous.position === next.position && ((!next.visible && !next.dragWidth) || previous.children === next.children));

const styles = StyleSheet.create({ clip: { overflow: 'hidden' } });

/** 只保留访问过的真实页；项目一侧仍只有当前一页，不是每个项目/会话一份。 */
export function RetainedTabScenes({ active, scenes, position, dragWidth }: Motion & {
  active: TabKey | null; scenes: Record<TabKey, ReactNode>;
}) {
  const [visited, setVisited] = useState(empty);
  useLayoutEffect(() => {
    if (active && !visited.includes(active)) setVisited([...visited, active]);
  }, [active, visited]);
  const width = active ? dragWidth : 0;
  return tabs.map(name => width || name === active || visited.includes(name)
    ? <Scene position={position} dragWidth={width} key={name} name={name} visible={name === active}>{scenes[name]}</Scene>
    : null);
}
