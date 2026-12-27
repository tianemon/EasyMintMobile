import { Activity, memo, useLayoutEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, StyleSheet, View } from 'react-native';
import type { TabKey } from './BottomTabs';

const tabs = ['mibo', 'project', 'cloud-assets'] as const;
const empty: readonly TabKey[] = [];
type Motion = { position: Animated.Value; dragWidth: number };

// 定位层始终在 Activity 外。隐藏页面不持有原生动画，也不负责清除上一次手势的位移。
const Scene = memo(function Scene({ visible, name, children, width }: {
  visible: boolean; name: TabKey; children: ReactNode; width: number;
}) {
  const left = tabs.indexOf(name) * width;
  const shown = visible || width > 0;
  return <View collapsable={false} testID={`tab-scene-${name}`} pointerEvents={visible && !width ? 'box-none' : 'none'}
    accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
    style={[StyleSheet.absoluteFill, styles.clip, { left, right: (tabs.length - 1) * width - left }]}>
    <Activity name={name} mode={shown ? 'visible' : 'hidden'}>{children}</Activity>
  </View>;
}, (previous, next) => previous.visible === next.visible && previous.width === next.width &&
  ((!next.visible && !next.width) || previous.children === next.children));

const styles = StyleSheet.create({ clip: { overflow: 'hidden' } });

/** 整条分页带共享一个位移。静止时滑块继续运动也不会带走点击选中的页面。 */
export function RetainedTabScenes({ active, scenes, position, dragWidth }: Motion & {
  active: TabKey | null; scenes: Record<TabKey, ReactNode>;
}) {
  const [visited, setVisited] = useState(empty);
  useLayoutEffect(() => {
    if (active && !visited.includes(active)) setVisited([...visited, active]);
  }, [active, visited]);
  const width = active ? dragWidth : 0;
  const style = useMemo(() => {
    const translateX = position.interpolate({
      inputRange: [0, tabs.length - 1],
      outputRange: [0, -(tabs.length - 1) * width],
      extrapolate: 'clamp',
    });
    return { transform: [{ translateX }] };
  }, [position, width]);
  return <Animated.View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { right: -(tabs.length - 1) * width }, style]}>
    {tabs.map(name => width || name === active || visited.includes(name)
      ? <Scene width={width} key={name} name={name} visible={name === active}>{scenes[name]}</Scene>
      : null)}
  </Animated.View>;
}
