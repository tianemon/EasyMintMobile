import { Activity, memo, useLayoutEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import type { TabKey } from './BottomTabs';

const tabs = ['mibo', 'project', 'cloud-assets'] as const;
const empty: readonly TabKey[] = [];

// Fabric 隐藏原生树并断开 effects；memo 避免 App 的高频消息更新唤醒离屏页。
const Scene = memo(function Scene({ visible, name, children }: {
  visible: boolean; name: TabKey; children: ReactNode;
}) {
  return <Activity name={name} mode={visible ? 'visible' : 'hidden'}>
    <View testID={`tab-scene-${name}`} pointerEvents={visible ? 'box-none' : 'none'}
      accessibilityElementsHidden={!visible} importantForAccessibility={visible ? 'auto' : 'no-hide-descendants'}
      style={StyleSheet.absoluteFill}>{children}</View>
  </Activity>;
}, (previous, next) => previous.visible === next.visible && (!next.visible || previous.children === next.children));

/** 只保留访问过的真实页；项目一侧仍只有当前一页，不是每个项目/会话一份。 */
export function RetainedTabScenes({ active, scenes }: {
  active: TabKey | null; scenes: Record<TabKey, ReactNode>;
}) {
  const [visited, setVisited] = useState(empty);
  useLayoutEffect(() => {
    if (active && !visited.includes(active)) setVisited([...visited, active]);
  }, [active, visited]);
  return tabs.map(name => name === active || visited.includes(name)
    ? <Scene key={name} name={name} visible={name === active}>{scenes[name]}</Scene>
    : null);
}
