import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, PanResponder, Pressable, StyleSheet, View, type ViewInstance } from 'react-native';
import { SettingsText, useSettingsColor } from '../theme/SettingsThemePaint';
import type { ThemeMode } from '../theme/theme-preference';
import type { ThemeColors } from '../theme/tokens';
import { fontSize, radius } from '../theme/tokens';
import { useTheme, useThemeMode, useThemedStyles } from '../theme/theme-context';
import { advanceJelly, JELLY_OVERHANG, jellyScale, jellyStrength, jellyTurnCarry } from '../theme/appearance-jelly';
import { LensBackdrop } from './LensBackdrop';
import { AppearanceIcon } from './icons';

const ITEMS: { mode: ThemeMode; label: string }[] = [
  { mode: 'light', label: '浅色' },
  { mode: 'dark', label: '深色' },
  { mode: 'auto', label: '自动' },
];

const PADDING = 4;
const HEIGHT = 54;
const THUMB_HEIGHT = HEIGHT - PADDING * 2;

/**
 * 外观切换：三段式滑动选择器。
 *
 * 轨道沿用设置卡片的纯色与描边，只有滑块使用液态玻璃：
 * 轨道内的选中块，位移带一点回弹
 * （模板是 `cubic-bezier(.18,1.35,.32,1)`，这里用 spring 近似）。
 *
 * 交互：
 * - 点某一档：选中块滑过去
 * - 按住左右拖：块**实时跟手**，松手吸附到最近一档（模板的 tab 只支持点击，这里必须可拖）
 * - 读屏：每段仍是 button + selected
 */
export function AppearanceSlider() {
  const { mode, setMode } = useThemeMode();
  const { colors, effectiveMode } = useTheme();
  const trackColor = useSettingsColor('glassFillStrong');
  const styles = useThemedStyles(makeStyles);
  const [width, setWidth] = useState(0);
  const trackTarget = useRef<ViewInstance>(null);
  const index = Math.max(0, ITEMS.findIndex((item) => item.mode === mode));
  const scale = (width - PADDING * 2) / 3;

  /** 以「档位」为单位的位置（0–2），拖动时是小数，松手吸附成整数 */
  const position = useRef(new Animated.Value(index)).current;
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
  const [dragging, setDragging] = useState(false);
  const indexRef = useRef(index);
  const segmentRef = useRef(scale);
  const modeRef = useRef(mode);
  const startRef = useRef(index);
  indexRef.current = index;
  segmentRef.current = scale;
  modeRef.current = mode;

  // 外部切换（点按 / 系统变更）时滑过去；拖动中不抢位置
  useEffect(() => {
    if (dragging) return;
    Animated.spring(position, { toValue: index, useNativeDriver: true, speed: 18, bounciness: 7 }).start();
  }, [dragging, index, position]);

  const settle = (value: number): void => {
    Animated.spring(position, { toValue: value, useNativeDriver: true, speed: 18, bounciness: 7 }).start();
  };

  const responder = useRef(PanResponder.create({
    // 只有明显横向拖动才接管，轻点仍然落到各段的 Pressable 上。
    // 必须用 Capture：每段是 Pressable，按下就拿到 responder，不抢在前面的话拖不动
    onMoveShouldSetPanResponderCapture: (_event, gesture) => Math.abs(gesture.dx) > 4 && Math.abs(gesture.dx) > Math.abs(gesture.dy),
    onPanResponderGrant: () => {
      position.stopAnimation();
      shape.dragging = true;
      shape.target = shape.peak = 0;
      startRef.current = indexRef.current;
      setDragging(true);
    },
    onPanResponderMove: (_event, gesture) => {
      const segment = segmentRef.current;
      if (!segment) return;
      const next = Math.max(0, Math.min(2, startRef.current + gesture.dx / segment));
      position.setValue(next);
      shape.target = reducedMotion.current ? 0 : jellyStrength(gesture.vx);
      shape.moveTime = performance.now();
      if (shape.target >= jellyTurnCarry(shape.peak, shape.moveTime - shape.peakAt)) {
        shape.peak = shape.target;
        shape.peakAt = shape.moveTime;
      }
      animateShape();
    },
    onPanResponderRelease: (_event, gesture) => {
      const segment = segmentRef.current;
      setDragging(false);
      resetShape();
      if (!segment) { settle(indexRef.current); return; }
      const next = Math.max(0, Math.min(2, Math.round(startRef.current + gesture.dx / segment)));
      if (ITEMS[next].mode !== modeRef.current) setMode(ITEMS[next].mode);
      else settle(next);
    },
    onPanResponderTerminate: () => {
      setDragging(false);
      resetShape();
      settle(indexRef.current);
    },
  })).current;

  const translateX = position.interpolate({
    inputRange: [0, 1, 2],
    outputRange: [0, segmentRef.current, segmentRef.current * 2],
    extrapolate: 'clamp',
  });

  const squashed = jellyScale(scale, HEIGHT - PADDING * 2, HEIGHT);
  const scaleX = squeeze.interpolate({ inputRange: [-0.24, 0, 1], outputRange: [1.11, 1, squashed.x], extrapolate: 'clamp' });
  const scaleY = squeeze.interpolate({ inputRange: [-0.24, 0, 1], outputRange: [0.88, 1, squashed.y], extrapolate: 'clamp' });

  return <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} {...responder.panHandlers}>
    <View style={styles.track}>
      <View ref={trackTarget} collapsable={false} pointerEvents="box-none" style={styles.opticalTarget}>
        <Animated.View style={[styles.trackInner, styles.trackFill, trackColor && { backgroundColor: trackColor }]}>
          <View pointerEvents="none" style={styles.trackRim} />
          <View style={styles.items}>
            {ITEMS.map((item) => {
              const selected = item.mode === mode;
              return <Pressable key={item.mode} accessibilityRole="button" accessibilityState={{ selected }}
                onPress={() => setMode(item.mode)} style={styles.segment}>
                <AppearanceIcon mode={item.mode} size={17} color={selected ? colors.accent : colors.textSecondary} />
                <SettingsText tone={selected ? 'accent' : 'textSecondary'} style={[styles.label, selected && styles.labelActive]}>{item.label}</SettingsText>
              </Pressable>;
            })}
          </View>
        </Animated.View>
      </View>
      {width > PADDING * 2 && <Animated.View pointerEvents="none" collapsable={false}
        style={[styles.thumb, { width: scale, transform: [{ translateX }, { scaleX }, { scaleY }] }]}>
        <LensBackdrop selection opticsTheme={effectiveMode} target={trackTarget} radius={THUMB_HEIGHT / 2}>
          <View style={styles.thumbFallback} />
        </LensBackdrop>
      </Animated.View>}
    </View>
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  track: { height: HEIGHT, overflow: 'visible' },
  // Give the native lens real drawing space beyond the 54dp track. Padding
  // keeps labels and hit targets where they were, without clipping the lens.
  opticalTarget: { ...StyleSheet.absoluteFill, top: -JELLY_OVERHANG, bottom: -JELLY_OVERHANG, paddingVertical: JELLY_OVERHANG },
  trackFill: { backgroundColor: colors.glassFillStrong, borderRadius: radius.full, overflow: 'hidden' },
  trackRim: { ...StyleSheet.absoluteFill, borderRadius: radius.full, borderWidth: 1, borderColor: colors.glassRim, opacity: 0.5 },
  trackInner: { flex: 1, padding: PADDING },
  // 选中块：与轨道内容盒齐平（模板 .ios-tab-selection 的 top/bottom 就等于 tabbar 的 padding）
  thumb: { position: 'absolute', left: PADDING, top: PADDING, bottom: PADDING },
  thumbFallback: { ...StyleSheet.absoluteFill, borderRadius: radius.full, borderWidth: 1, borderTopColor: colors.glassRim, borderBottomColor: colors.glassRim, borderLeftColor: colors.glassShadow, borderRightColor: colors.glassShadow },
  items: { flex: 1, flexDirection: 'row', zIndex: 1 },
  segment: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: radius.lg },
  label: { fontSize: fontSize.sm, color: colors.textSecondary },
  labelActive: { color: colors.accent, fontWeight: '600' },
});
