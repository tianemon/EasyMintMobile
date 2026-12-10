import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import type { RefObject } from 'react';
import { NavigationBarBackdrop } from './NavigationBarBackdrop';
import type { ThemeColors } from '../theme/tokens';
import { tabBarHeight } from '../theme/layout';
import { fontSize, miboNeutral, radius, space } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';

export type TabKey = 'project' | 'mibo';

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'mibo', label: 'MiBo' },
  { key: 'project', label: '项目' },
];

type BottomTabsProps = {
  active: TabKey;
  onHeightChange?: (height: number) => void;
  onChange: (tab: TabKey) => void;
  /** 各 tab 的未读数：大于 0 才画角标（MiBo 的回复数减去本机已读位置） */
  badges?: Partial<Record<TabKey, number>>;
  /** 页面内容的模糊目标：底部栏与顶部条同一套玻璃（不传就退回纯底色） */
  blurTarget?: RefObject<View | null>;
};

/**
 * 全局底部切换栏：项目 / MiBo。
 *
 * 绝对定位在内容上方；把实测高度通知页面，用来避让输入卡与列表的悬浮按钮。
 * 切换不销毁另一侧的状态——项目侧的页面层级与会话运行态都留在 App 的状态里。
 */
export function BottomTabs({ active, onChange, badges, blurTarget, onHeightChange }: BottomTabsProps) {
  const styles = useThemedStyles(makeStyles);
  const { effectiveMode } = useTheme();
  return (
    <View style={styles.bar} onLayout={(event) => onHeightChange?.(event.nativeEvent.layout.height)}>
      <NavigationBarBackdrop blurTarget={blurTarget} />
      {TABS.map((tab) => {
        const selected = tab.key === active;
        const unread = badges?.[tab.key] ?? 0;
        return (
          <Pressable key={tab.key} accessibilityRole="tab" accessibilityState={{ selected }}
            style={({ pressed }) => [styles.tab, pressed && styles.tabPressed]} onPress={() => onChange(tab.key)}>
            <View style={styles.labelRow}>
              <Text style={[styles.label, selected ? styles.labelActive : { color: miboNeutral[effectiveMode].textSecondary }]}>{tab.label}</Text>
              {unread > 0 && (
                <View style={styles.badge}><Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text></View>
              )}
            </View>
            <View style={[styles.indicator, selected && styles.indicatorOn]} />
          </Pressable>
        );
      })}
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  // 栏内保持均匀材质，不向栏外叠加渐隐。
  // 绝对定位：栏浮在页面内容之上，列表从它下面滚过，玻璃才有真实模糊
  // 页面的避让取实际布局高度，tabBarHeight 只作为初次测量前的值。
  bar: {
    position: 'absolute', left: 0, right: 0, bottom: 0, minHeight: tabBarHeight,
    flexDirection: 'row', alignItems: 'center', gap: space.s2,
    paddingHorizontal: space.s4, backgroundColor: 'transparent',
  },
  // 选中不再铺一块灰色方块：文字变色 + 底下一条短指示条，按压只降透明度
  tab: { flex: 1, alignSelf: 'stretch', justifyContent: 'center', alignItems: 'center', gap: 4 },
  tabPressed: { opacity: 0.55 },
  labelRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  label: { color: colors.textSecondary, fontSize: fontSize.body },
  labelActive: { color: colors.accent, fontWeight: '600' },
  indicator: { width: 14, height: 3, borderRadius: 2, backgroundColor: 'transparent' },
  indicatorOn: { backgroundColor: colors.accent },
  badge: { minWidth: 18, paddingHorizontal: 5, paddingVertical: 1, borderRadius: radius.full, backgroundColor: colors.accent, alignItems: 'center' },
  badgeText: { color: colors.textInverse, fontSize: fontSize.xxs, fontWeight: '700' },
});
