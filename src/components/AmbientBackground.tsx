import { Animated, Platform, StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import Svg, { Defs, RadialGradient, Rect, Stop } from 'react-native-svg';
import { useMemo } from 'react';
import { mistPalettes, themeSteps } from '../theme/theme-palettes';
import { useSettingsColorProgress } from '../theme/SettingsThemePaint';
import { useTheme } from '../theme/theme-context';

/**
 * 环境层：整页的底色 + 三团柔光。
 *
 * 玻璃材质成立的前提是「背后有东西可透」——纯灰底上做毛玻璃只会得到一块半透明色，
 * 看不出材质。这里用三团大半径径向渐变（绿 / 蓝 / 冷灰蓝）铺在页面底色上，
 * 不参与滚动、不随内容重绘，成本只有一次静态绘制。
 *
 * 挂在 App 根节点、所有页面之下；页面自身的底色要透明，否则会把这一层盖掉。
 */
export function AmbientBackground({ style }: { style?: StyleProp<ViewStyle> } = {}) {
  const { colors } = useTheme();
  return <AmbientArt colors={colors} style={style} />;
}

/** Blend only the actual static background layers; UI and text are never overlaid. */
export function SettingsAmbientBackground({ style, idle }: { style?: StyleProp<ViewStyle>; idle: boolean }) {
  const progress = useSettingsColorProgress();
  if (!progress) return idle ? <AmbientBackground style={style} /> : null;
  return <SettingsAmbientBlend progress={progress} style={style} />;
}

function SettingsAmbientBlend({ progress, style }: { progress: Animated.Value; style?: StyleProp<ViewStyle> }) {
  const opacity = useMemo(() => progress.interpolate({
    inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp',
  }), [progress]);
  return <>
    <AmbientArt colors={mistPalettes[0]} style={style} />
    <Animated.View pointerEvents="none" renderToHardwareTextureAndroid shouldRasterizeIOS
      style={[StyleSheet.absoluteFill, style, { opacity }]}>
      <AmbientArt colors={mistPalettes[themeSteps]} />
    </Animated.View>
  </>;
}

function AmbientArt({ style, colors }: { style?: StyleProp<ViewStyle>; colors: ReturnType<typeof useTheme>['colors'] }) {
  const android = Platform.OS === 'android';
  const art = <Svg style={android ? StyleSheet.absoluteFill : [StyleSheet.absoluteFill, style]} pointerEvents="none">
    <Defs>
      <RadialGradient id="amb-green" cx="4%" cy="-8%" rx="90%" ry="70%">
        <Stop offset="0" stopColor={colors.ambientGreen} stopOpacity={0.95} />
        <Stop offset="1" stopColor={colors.ambientGreen} stopOpacity={0} />
      </RadialGradient>
      <RadialGradient id="amb-blue" cx="102%" cy="2%" rx="80%" ry="62%">
        <Stop offset="0" stopColor={colors.ambientBlue} stopOpacity={0.9} />
        <Stop offset="1" stopColor={colors.ambientBlue} stopOpacity={0} />
      </RadialGradient>
      <RadialGradient id="amb-cool" cx="46%" cy="112%" rx="85%" ry="60%">
        <Stop offset="0" stopColor={colors.ambientCool} stopOpacity={0.85} />
        <Stop offset="1" stopColor={colors.ambientCool} stopOpacity={0} />
      </RadialGradient>
    </Defs>
    <Rect width="100%" height="100%" fill={colors.ambientBase} />
    <Rect width="100%" height="100%" fill="url(#amb-green)" />
    <Rect width="100%" height="100%" fill="url(#amb-blue)" />
    <Rect width="100%" height="100%" fill="url(#amb-cool)" />
  </Svg>;
  if (!android) return art;
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { overflow: 'hidden', backgroundColor: colors.ambientBase }, style]}>
    <View style={styles.lowResolution}>{art}</View>
  </View>;
}

// react-native-svg rasterizes an Android SvgView to a bitmap at its layout size.
// These broad gradients have no fine detail, so rasterize 1/9 as many pixels and
// let the native compositor scale the resulting texture. Keep insets on the
// unscaled viewport so the blend and idle layers share exactly the same bounds.
const styles = StyleSheet.create({
  lowResolution: {
    position: 'absolute', left: 0, top: 0, width: '33.33333%', height: '33.33333%',
    transformOrigin: 'top left', transform: [{ scale: 3 }],
  },
});
