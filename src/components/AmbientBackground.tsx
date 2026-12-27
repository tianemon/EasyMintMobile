import { Animated, StyleSheet, View } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { useMemo } from 'react';
import { mistPalettes, themeSteps } from '../theme/theme-palettes';
import { useSettingsColorProgress } from '../theme/SettingsThemePaint';
import { useTheme, useThemeTransition } from '../theme/theme-context';

/** 内容滚动时保持底色稳定，主题切换只混合两层纯色。 */
export function AmbientBackground({ style }: { style?: StyleProp<ViewStyle> } = {}) {
  const { colors } = useTheme();
  const motion = useThemeTransition();
  if (motion?.active) return <SettingsAmbientBlend progress={motion.progress} style={style} />;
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
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, { backgroundColor: colors.content }, style]} />;
}
