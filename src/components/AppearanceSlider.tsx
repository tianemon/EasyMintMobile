import { useLiquidPress } from './useLiquidPress';
import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, View, type ViewInstance } from 'react-native';
import { SettingsText, useSettingsColor } from '../theme/SettingsThemePaint';
import type { ThemeMode } from '../theme/theme-preference';
import type { ThemeColors } from '../theme/tokens';
import { fontSize, radius } from '../theme/tokens';
import { useTheme, useThemeMode, useThemedStyles } from '../theme/theme-context';
import { useLiquidThumb } from './useLiquidThumb';
import { JELLY_OVERHANG } from '../theme/appearance-jelly';
import { LensBackdrop } from './LensBackdrop';
import { AppearanceIcon } from './icons';

const ITEMS: { mode: ThemeMode; label: string }[] = [
  { mode: 'light', label: '浅色' },
  { mode: 'dark', label: '深色' },
  { mode: 'auto', label: '自动' },
];

const PADDING = 4;
const HEIGHT = 54;
const REST_HEIGHT = 44;
const THUMB_HEIGHT = 64;
const EXPAND = 6;
const OVERHANG = JELLY_OVERHANG + 2;

/**
 * 外观切换：三段式滑动选择器。
 *
 * 交互：
 * - 点某一档：选中块滑过去
 * - 按住左右拖：块**实时跟手**，松手吸附到最近一档（模板的 tab 只支持点击，这里必须可拖）
 * - 读屏：每段仍是 button + selected
 */
export function AppearanceSlider() {
  const { mode, setMode } = useThemeMode();
  const { colors, effectiveMode } = useTheme();
  const restColor = useSettingsColor('composerActive') ?? colors.composerActive;
  const trackColor = useSettingsColor('glassFillStrong');
  const styles = useThemedStyles(makeStyles);
  const [width, setWidth] = useState(0);
  const trackTarget = useRef<ViewInstance>(null);
  const index = Math.max(0, ITEMS.findIndex((item) => item.mode === mode));
  const scale = (width - PADDING * 2) / 3;

  /** 以「档位」为单位的位置（0–2），拖动时是小数，松手吸附成整数 */
  const position = useRef(new Animated.Value(index)).current;
  const lensWidth = Math.max(1, scale) + EXPAND * 2;
  const thumb = useLiquidThumb(lensWidth, THUMB_HEIGHT, HEIGHT);
  const { setHeld, lensVisible, lift, restOpacity } = useLiquidPress(thumb.reducedMotion);
  const scaleX = Animated.multiply(thumb.scaleX, lift.interpolate({
    inputRange: [0, 1], outputRange: [Math.max(1, scale) / lensWidth, 1],
  }));
  const scaleY = Animated.multiply(thumb.scaleY, lift.interpolate({
    inputRange: [0, 1], outputRange: [REST_HEIGHT / THUMB_HEIGHT, 1],
  }));
  const panning = useRef(false);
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
      panning.current = true;
      setHeld(true);
      thumb.begin();
      startRef.current = indexRef.current;
      setDragging(true);
    },
    onPanResponderMove: (_event, gesture) => {
      const segment = segmentRef.current;
      if (!segment) return;
      const next = Math.max(0, Math.min(2, startRef.current + gesture.dx / segment));
      position.setValue(next);
      thumb.move(gesture.vx);
    },
    onPanResponderRelease: (_event, gesture) => {
      const segment = segmentRef.current;
      panning.current = false;
      setHeld(false);
      setDragging(false);
      thumb.end();
      if (!segment) { settle(indexRef.current); return; }
      const next = Math.max(0, Math.min(2, Math.round(startRef.current + gesture.dx / segment)));
      if (ITEMS[next].mode !== modeRef.current) setMode(ITEMS[next].mode);
      else settle(next);
    },
    onPanResponderTerminate: () => {
      panning.current = false;
      setHeld(false);
      setDragging(false);
      thumb.end();
      settle(indexRef.current);
    },
  })).current;

  const translateX = position.interpolate({
    inputRange: [0, 1, 2],
    outputRange: [0, segmentRef.current, segmentRef.current * 2],
    extrapolate: 'clamp',
  });

  return <View onLayout={(event) => setWidth(event.nativeEvent.layout.width)} {...responder.panHandlers}>
    <View style={styles.track}>
      <View ref={trackTarget} collapsable={false} pointerEvents="box-none" style={styles.opticalTarget}>
        <Animated.View style={[styles.trackInner, styles.trackFill, trackColor && { backgroundColor: trackColor }]}>
          {scale > 0 && <Animated.View pointerEvents="none" testID="appearance-rest"
            style={[styles.rest, { width: scale, backgroundColor: restColor, opacity: restOpacity, transform: [{ translateX }] }]} />}
          <View style={styles.items}>
            {ITEMS.map((item) => {
              const selected = item.mode === mode;
              return <Pressable key={item.mode} accessibilityRole="button" accessibilityState={{ selected }}
                onPressIn={selected ? () => setHeld(true) : undefined}
                onPressOut={selected ? () => { if (!panning.current) setHeld(false); } : undefined}
                onPress={() => setMode(item.mode)} style={styles.segment}>
                <AppearanceIcon mode={item.mode} size={17} color={selected ? colors.accent : colors.textSecondary} />
                <SettingsText tone={selected ? 'accent' : 'textSecondary'} style={[styles.label, selected && styles.labelActive]}>{item.label}</SettingsText>
              </Pressable>;
            })}
          </View>
        </Animated.View>
      </View>
      {lensVisible && scale > 0 && <Animated.View pointerEvents="none" collapsable={false}
        style={[styles.thumb, { width: lensWidth, transform: [{ translateX }, { scaleX }, { scaleY }] }]}>
        <LensBackdrop selection bottomTab opticsTheme={effectiveMode} target={trackTarget} radius={THUMB_HEIGHT / 2}>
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
  opticalTarget: { ...StyleSheet.absoluteFill, top: -OVERHANG, bottom: -OVERHANG, left: -OVERHANG, right: -OVERHANG, padding: OVERHANG },
  trackFill: { backgroundColor: colors.glassFillStrong, borderRadius: radius.full, overflow: 'hidden' },
  trackInner: { flex: 1, padding: PADDING },
  rest: { position: 'absolute', left: PADDING, top: (HEIGHT - REST_HEIGHT) / 2, height: REST_HEIGHT, borderRadius: radius.full },
  thumb: { position: 'absolute', left: PADDING - EXPAND, top: (HEIGHT - THUMB_HEIGHT) / 2, height: THUMB_HEIGHT },
  thumbFallback: { ...StyleSheet.absoluteFill, borderRadius: radius.full, backgroundColor: colors.composerActive },
  items: { flex: 1, flexDirection: 'row', zIndex: 1 },
  segment: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, borderRadius: radius.lg },
  label: { fontSize: fontSize.sm, color: colors.textSecondary },
  labelActive: { color: colors.accent, fontWeight: '600' },
});
