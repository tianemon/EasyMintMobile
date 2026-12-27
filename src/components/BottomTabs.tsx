import { LensBackdrop } from './LensBackdrop';
import { useLiquidThumb } from './useLiquidThumb';
import { JELLY_OVERHANG } from '../theme/appearance-jelly';
import { AccessibilityInfo, Animated, Pressable, StyleSheet, View, type ViewInstance } from 'react-native';
import { Text } from './Typography';
import { CloudAssetsIcon, ProjectTabIcon } from './icons';
import { MiBoTabIcon, miboTabPortrait } from './MiBoTabIcon';
import type { MintBotStyle } from '../mibo/types';
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from 'react';
import { tabSlideOffset, useTabPan } from './TabPan';
import { NavigationBarBackdrop, NavigationCapsule } from './NavigationBarBackdrop';
import type { ThemeColors } from '../theme/tokens';
import { bottomTabs as TABS, bottomTabIconSize, bottomTabPositions, miboTabRightEdge, tabBarHeight, tabBottomGap, tabCapsuleHeight, tabCapsuleInsets } from '../theme/layout';
import { bottomTabColors, fontSize, radius, space } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';

export type TabKey = (typeof TABS)[number]['key'];

const PILL_WIDTH = 66;
const PILL_HEIGHT = 48;
const TAB_INDICES = [0, 1, 2];

type BottomTabsProps = {
  active: TabKey;
  position: Animated.Value;
  onDragWidth: (width: number) => void;
  miboStyle?: MintBotStyle;
  onHeightChange?: (height: number) => void;
  onChange: (tab: TabKey) => void;
  /** 各 tab 的未读数：大于 0 才画角标（MiBo 的回复数减去本机已读位置） */
  badges?: Partial<Record<TabKey, number>>;
};

/**
 * 全局底部切换栏：MiBo / 项目 / 功能。
 *
 * 绝对定位在内容上方；把实测高度通知页面，用来避让输入卡与列表的悬浮按钮。
 * 切换不销毁另一侧的状态——项目侧的页面层级与会话运行态都留在 App 的状态里。
 */
function tabIcon(tab: TabKey, color: string, selected: boolean, miboStyle?: MintBotStyle) {
  const size = bottomTabIconSize[tab];
  return tab === 'mibo' ? <MiBoTabIcon style={miboStyle} size={size} selected={selected} />
    : tab === 'project' ? <ProjectTabIcon size={size} color={color} />
      : <CloudAssetsIcon size={size} color={color} />;
}

export function BottomTabs({ active, position, onDragWidth, miboStyle, onChange, badges, onHeightChange }: BottomTabsProps) {
  const styles = useThemedStyles(makeStyles);
  const [width, setWidth] = useState(0);
  const { effectiveMode } = useTheme();
  const palette = bottomTabColors[effectiveMode];
  const { centers, touchWidth } = bottomTabPositions(width, space.s4, space.s2, miboTabRightEdge[miboTabPortrait(miboStyle)]);
  const currentIndex = TABS.findIndex(tab => tab.key === active);
  const translateX = useMemo(() => position.interpolate({
    inputRange: TAB_INDICES, outputRange: centers, extrapolate: 'extend',
  }), [position, centers[0], centers[1], centers[2]]);
  const track = useRef<ViewInstance>(null);
  const thumb = useLiquidThumb(PILL_WIDTH, PILL_HEIGHT, tabCapsuleHeight);
  const [inkIndex, setInkIndex] = useState(currentIndex);
  const inkRef = useRef(currentIndex);
  const displayedPosition = useRef(currentIndex);
  const measuredWidth = useRef(0);
  const reducedMotion = useRef(false);
  const latest = useRef({ centers, currentIndex });
  latest.current = { centers, currentIndex };

  const generation = useRef(0);
  const settle = useMemo(() => (index: number) => {
    const ticket = ++generation.current;
    if (reducedMotion.current) { position.setValue(index); onDragWidth(0); return; }
    Animated.spring(position, {
      toValue: index, stiffness: 360, damping: 29, mass: 0.92, useNativeDriver: true, isInteraction: false,
    }).start(({ finished }) => {
      if (finished && generation.current === ticket) onDragWidth(0);
    });
  }, [position, onDragWidth]);

  const { drag, panHandlers } = useTabPan(position, {
    centers: width > 0 ? centers : [], selected: currentIndex,
    currentPosition: () => displayedPosition.current,
    onVelocity: thumb.move,
    onStart: () => { thumb.begin(); ++generation.current; onDragWidth(measuredWidth.current); },
    onSelect: index => { thumb.end(); onChange(TABS[index].key); },
    onSettle: index => { thumb.end(); settle(index); },
  });

  useEffect(() => {
    let mounted = true;
    let changed = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      changed = true;
      reducedMotion.current = value;
      if (value && !drag.current) { position.setValue(latest.current.currentIndex); onDragWidth(0); }
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (mounted && !changed) reducedMotion.current = value;
    }).catch(() => {});
    const listener = position.addListener(({ value }) => {
      displayedPosition.current = value;
      const x = tabSlideOffset(latest.current.centers, value);
      const index = latest.current.centers.findIndex((center, i) =>
        Math.abs(center - x) <= (PILL_WIDTH - bottomTabIconSize[TABS[i].key]) / 2 + 2);
      if (inkRef.current !== index) {
        inkRef.current = index;
        setInkIndex(index);
      }
    });
    return () => {
      mounted = false;
      ++generation.current;
      onDragWidth(0);
      drag.current = null;
      subscription.remove();
      position.removeListener(listener);
      position.stopAnimation();
    };
  }, [drag, position, onDragWidth]);

  useLayoutEffect(() => {
    if (!width) return;
    if (drag.current) thumb.end();
    if (measuredWidth.current !== width) {
      measuredWidth.current = width;
      onDragWidth(0);
      drag.current = null;
      displayedPosition.current = currentIndex;
      inkRef.current = currentIndex;
      setInkIndex(currentIndex);
      position.setValue(currentIndex);
      return;
    }
    // 外部导航可能在拖动中改变当前页。废弃旧手势，避免松手时覆盖新页面。
    drag.current = null;
    settle(currentIndex);
  }, [width, currentIndex, position, settle, drag, onDragWidth]);

  return (
    <View style={styles.bar} onLayout={({ nativeEvent: { layout } }) => {
      setWidth(layout.width);
      onHeightChange?.(layout.height);
    }}>
      <NavigationBarBackdrop height={tabBarHeight} bottom />
      {width > 0 && <>
        <View ref={track} collapsable={false} pointerEvents="box-none" style={styles.opticalTarget}>
          <View style={styles.track} pointerEvents="box-none">
            <NavigationCapsule style={[styles.capsule, tabCapsuleInsets(width, centers)]} />
            {TABS.map((tab, index) => {
              const selected = tab.key === active;
              const icon = tabIcon(tab.key, index === inkIndex ? palette.selectedInk : palette.idleInk, selected, miboStyle);
              return <View key={tab.key} style={[styles.tab, { left: centers[index] - touchWidth / 2, width: touchWidth }]}
                {...(selected ? panHandlers : {})}>
                <Pressable accessibilityRole="tab" accessibilityLabel={tab.label} accessibilityState={{ selected }}
                  style={({ pressed }) => [styles.button, pressed && styles.pressed]}
                  onPress={() => {
                    if (selected || drag.current) return;
                    // 吸附还未结束时也允许直接点选。旧弹簧不能再控制新页面的位置。
                    ++generation.current;
                    onDragWidth(0);
                    onChange(tab.key);
                  }}>
                  {icon}
                </Pressable>
              </View>;
            })}
          </View>
        </View>
        <Animated.View pointerEvents="none" collapsable={false} accessibilityElementsHidden testID="bottom-tab-selection"
          style={[styles.pill, { transform: [{ translateX }, { scaleX: thumb.scaleX }, { scaleY: thumb.scaleY }] }]}>
          <LensBackdrop selection bottomTab opticsTheme={effectiveMode} target={track} radius={PILL_HEIGHT / 2}>
            <View style={styles.thumbFallback} />
          </LensBackdrop>
        </Animated.View>
        <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.overlay}>
          {TABS.map((tab, index) => {
            const unread = badges?.[tab.key] ?? 0;
            return unread > 0 && <View key={tab.key} style={[styles.badge, { left: centers[index] + 8 }]}>
              <Text style={styles.badgeText}>{unread > 99 ? '99+' : unread}</Text>
            </View>;
          })}
        </View>
      </>}
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  // 底部间距计入实际高度，胶囊与点击区只占上方的可见部分。
  // 页面的避让取实际布局高度，tabBarHeight 只作为初次测量前的值。
  bar: {
    position: 'absolute', left: 0, right: 0, bottom: 0, minHeight: tabBarHeight,
    backgroundColor: 'transparent',
  },
  opticalTarget: { ...StyleSheet.absoluteFill, top: -JELLY_OVERHANG, bottom: -JELLY_OVERHANG },
  track: { ...StyleSheet.absoluteFill, top: JELLY_OVERHANG, bottom: JELLY_OVERHANG },
  capsule: { position: 'absolute', top: 0, height: tabCapsuleHeight, borderRadius: radius.full, overflow: 'hidden' },
  tab: { position: 'absolute', top: 0, bottom: tabBottomGap, justifyContent: 'center', alignItems: 'center' },
  button: { alignSelf: 'stretch', flex: 1, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  overlay: { position: 'absolute', left: 0, right: 0, top: 0, bottom: tabBottomGap },
  pill: { position: 'absolute', top: (tabCapsuleHeight - PILL_HEIGHT) / 2, left: -PILL_WIDTH / 2, width: PILL_WIDTH, height: PILL_HEIGHT, borderRadius: radius.full },
  thumbFallback: { ...StyleSheet.absoluteFill, borderRadius: radius.full, backgroundColor: colors.composerActive },
  badge: { position: 'absolute', top: '50%', transform: [{ translateY: -17 }], minWidth: 18, paddingHorizontal: 5, paddingVertical: 1, borderRadius: radius.full, backgroundColor: colors.accent, alignItems: 'center' },
  badgeText: { color: colors.textInverse, fontSize: fontSize.xxs, fontWeight: '700' },
});
