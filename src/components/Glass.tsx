import { useId } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Animated, StyleSheet, View, type ViewInstance } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { GlassShade, hasNativeLens, LensBackdrop, liveGlass } from './LensBackdrop';
import { SystemGlassBackdrop, useSystemGlass } from './SystemGlass';
import { BlurView } from 'expo-blur';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { useTheme } from '../theme/theme-context';

type GlassVariant = 'liquid' | 'frosted';

type GlassProps = {
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  /**
   * liquid：Android 自定义折射 / iOS 系统玻璃，用于输入卡和圆形悬浮按钮。
   * frosted：无描边的半透明底，给容器层（列表面板、设置分组、按钮）。
   */
  variant?: GlassVariant;
  /** 是否做背景模糊。默认关：容器背景是平滑环境色，模糊它没有收益，只有每帧取景的成本 */
  blur?: boolean;
  freezeBackdrop?: boolean;
  intensity?: number;
  /** Match the settings thumb’s optical profile while retaining blur. Android only. */
  composerOptics?: boolean;
  /** 底栏保留磨砂与半透明填色，边缘使用滑块的折射和色散。 */
  bottomTabBase?: boolean;
  /** Input-only contact shadow. */
  composerCastShade?: boolean;
  chatSurface?: boolean;
  radius?: number;
  fill?: string;
  animatedFill?: Animated.AnimatedInterpolation<string>;
  /** Android 必需：BlurView 只能模糊显式指定的 BlurTargetView，不传会静默退化为不模糊 */
  blurTarget?: RefObject<ViewInstance | null>;
  /** 是否抬升。背景层必须 false：Android elevation 会改变绘制顺序，画到同级内容之上并吃掉触摸 */
  elevated?: boolean;
  /** 仅叠加面光，不画轮廓。 */
  sheen?: boolean;
  /** 内容内边距。**不要用 style.padding**：那会把玻璃面本身缩小，文字反而贴到玻璃边缘被圆角切掉 */
  contentStyle?: StyleProp<ViewStyle>;
};

// 原生透镜自行处理光学边缘。磨砂面与低版本回退均不叠加描边。
export function Glass({
  children, style, variant = 'frosted', blur = false, freezeBackdrop, intensity = 44, composerOptics = false, bottomTabBase = false, composerCastShade = false, chatSurface = false, radius = 20,
  fill, animatedFill, blurTarget, elevated = true, contentStyle, sheen = true,
}: GlassProps) {
  const { colors, effectiveMode } = useTheme();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const tint = effectiveMode === 'dark' ? 'dark' : 'light';
  const dark = effectiveMode === 'dark';
  const systemGlass = useSystemGlass(variant === 'liquid' && blur);
  const nativeGlass = systemGlass === 'native';
  const liquidFallback = systemGlass === 'blur' || systemGlass === 'opaque';
  const liquidDecorations = variant === 'liquid' && !nativeGlass && !liquidFallback;
  const sharedOptics = liquidDecorations && composerOptics;
  const background = liquidFallback
    ? systemGlass === 'opaque' ? colors.card : colors.glassFillStrong
    : sharedOptics && blurTarget && hasNativeLens ? "transparent" : fill ?? (variant === 'liquid' ? colors.liquidFill : colors.glassFillStrong);
  const combined = !!(liveGlass && sharedOptics && blur && blurTarget && hasNativeLens);
  const backdrop = blur && !nativeGlass && systemGlass !== 'opaque' && (
    <LensBackdrop labOutset={combined ? 26 : undefined}
      bottomTab={bottomTabBase} chatSurface={chatSurface || composerCastShade}
      radius={liquidDecorations || bottomTabBase ? radius : 0} target={blurTarget} freezeSampling={freezeBackdrop}
      composerOptics={sharedOptics || bottomTabBase} composerContour={composerCastShade}
      opticsTheme={sharedOptics || bottomTabBase ? effectiveMode : undefined}>
      <BlurView pointerEvents="none" tint={tint} intensity={liquidFallback ? 44 : intensity} blurTarget={blurTarget}
        blurMethod="dimezisBlurViewSdk31Plus" style={StyleSheet.absoluteFill} />
    </LensBackdrop>
  );
  return <View
    collapsable={combined ? false : undefined}
    style={[
      styles.outer,
      {
        borderRadius: radius,
        shadowColor: colors.glassShadow,
        shadowOpacity: elevated ? (variant === 'liquid' ? 0.20 : 0.07) : 0,
        shadowRadius: variant === 'liquid' ? 16 : 6,
        shadowOffset: { width: 0, height: variant === 'liquid' ? 8 : 3 },
        elevation: elevated ? (variant === 'liquid' ? 7 : 2) : 0,
      },
      style,
    ]}>
    {combined && backdrop}
    <View style={[styles.clip, { borderRadius: radius }]}>
      {/* 材质层都不接触摸 */}
      {nativeGlass && <SystemGlassBackdrop radius={radius} colorScheme={effectiveMode} />}
      {!combined && backdrop}
      {!nativeGlass && (animatedFill
        ? <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: animatedFill }]} />
        : <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: background }]} />)}

      {liquidDecorations && sheen && <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <LinearGradient id={`${uid}-sheen`} x1="0" y1="0" x2="0.906" y2="0.423">
            <Stop offset="0%" stopColor="#ffffff" stopOpacity={dark ? 0.10 : 0.14} />
            <Stop offset="30%" stopColor="#ffffff" stopOpacity="0" />
            <Stop offset="66%" stopColor="#ffffff" stopOpacity="0" />
            <Stop offset="100%" stopColor="#ffffff" stopOpacity={dark ? 0.03 : 0.04} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${uid}-sheen)`} />
      </Svg>}

      {contentStyle ? <View style={[styles.content, contentStyle]}>{children}</View> : children}
    </View>
    {!combined && sharedOptics && blur && blurTarget && (composerCastShade || !dark) && <GlassShade radius={radius} light={!dark} />}
  </View>;
}

const styles = StyleSheet.create({
  outer: { backgroundColor: 'transparent' },
  // flexBasis auto + grow：外层 auto 高度时按内容撑开，外层 flex:1 时又能填满
  clip: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto', overflow: 'hidden' },
  content: { flexGrow: 1, flexShrink: 1, flexBasis: 'auto' },
});
