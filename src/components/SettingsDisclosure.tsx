import { NeutralSwitch as Switch } from './NeutralSwitch';
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { Animated, Easing, Keyboard, Pressable, StyleSheet, useAnimatedValue, View } from 'react-native';
import { useReduceMotion } from './useReduceMotion';
import { Text } from './Typography';
import { ChevronIcon } from './icons';
import { fontSize, space, type ThemeColors } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';

/** 首次展开时才加载配置；临时收起保留编辑中的内容。 */
export function SettingsDisclosure({ label, summary, children, defaultOpen, adjacentChevron, toggle }: {
  toggle?: { value: boolean; disabled: boolean; onValueChange: (value: boolean) => void };
  label: string; adjacentChevron?: boolean; defaultOpen?: boolean; summary?: ReactNode; children: ReactNode | ((collapse: () => void) => ReactNode);
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [open, setOpen] = useState<boolean | undefined>(defaultOpen || undefined);
  const reduceMotion = useReduceMotion();
  const progress = useAnimatedValue(defaultOpen ? 1 : 0);
  const bodyHeight = useAnimatedValue(0);
  const [measured, setMeasured] = useState(false);
  const [moving, setMoving] = useState(false);

  useLayoutEffect(() => {
    if (!moving) return;
    const toValue = open ? 1 : 0;
    if (reduceMotion || (!open && !measured)) {
      progress.setValue(toValue);
      setMoving(false);
      return;
    }
    if (!measured) return;
    // 高度和箭头同一进度；中途再点，从当前高度反向，不重置到端点。
    const motion = Animated.timing(progress, {
      toValue, duration: open ? 210 : 170, easing: Easing.out(Easing.cubic),
      useNativeDriver: false, isInteraction: false,
    });
    motion.start(({ finished }) => { if (finished) setMoving(false); });
    return () => motion.stop();
  }, [moving, measured, open, progress, reduceMotion]);

  const chevron = <Animated.View style={{ transform: [{ rotate: progress.interpolate({
    inputRange: [0, 1], outputRange: ['0deg', '90deg'],
  }) }] }}>
    <ChevronIcon size={15} direction="right" color={colors.textSecondary} strokeWidth={adjacentChevron ? 2 : undefined} />
  </Animated.View>;
  function expand(next: boolean) {
    Keyboard.dismiss();
    if (next === !!open) return;
    setOpen(next);
    setMoving(true);
  }
  const header = <Pressable accessibilityRole="button" accessibilityState={{ expanded: !!open }}
      onPress={() => expand(!open)}
      style={({ pressed }) => [styles.row, toggle && styles.grow, pressed && styles.pressed]}>
      {adjacentChevron ? <View style={styles.groupTitle}>
        <Text style={styles.label}>{label}</Text>
        {chevron}
      </View> : <Text style={[styles.label, styles.push]}>{label}</Text>}
      {typeof summary === 'string' ? <Text numberOfLines={1} style={styles.value}>{summary}</Text> : summary}
      {!adjacentChevron && chevron}
    </Pressable>;
  return <>
    {toggle ? <View style={styles.header}>
      {header}
      <Switch accessibilityLabel={label} disabled={toggle.disabled} value={toggle.value}
        onValueChange={enabled => { toggle.onValueChange(enabled); expand(enabled); }} />
    </View> : header}
    {open !== undefined && <Animated.View
      style={moving ? { overflow: 'hidden', height: Animated.multiply(progress, bodyHeight) } : open ? undefined : styles.hidden}
      pointerEvents={open ? 'auto' : 'none'} accessibilityElementsHidden={!open}
      importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
      {/* 内层按内容测量；展开结束后外层恢复自然高度，嵌套设置和校验提示可自由增减。 */}
      <View style={moving && styles.measuring} onLayout={({ nativeEvent }) => {
        if (!open) return;
        bodyHeight.setValue(nativeEvent.layout.height);
        if (!measured) setMeasured(true);
      }}>{typeof children === "function" ? children(() => expand(false)) : children}</View>
    </Animated.View>}
  </>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center' },
  grow: { flex: 1 },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52,
    paddingHorizontal: space.s4, paddingVertical: space.s2, gap: space.s2 },
  groupTitle: { flexDirection: 'row', alignItems: 'center', gap: space.s1, marginRight: 'auto' },
  label: { color: colors.textPrimary, fontSize: fontSize.base },
  push: { marginRight: 'auto' },
  value: { flexShrink: 1, textAlign: 'right', fontSize: fontSize.sm, color: colors.textSecondary },
  pressed: { backgroundColor: colors.inputField },
  measuring: { position: 'absolute', top: 0, left: 0, right: 0 },
  hidden: { display: 'none' },
});
