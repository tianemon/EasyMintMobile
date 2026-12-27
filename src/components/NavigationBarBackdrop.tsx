import { useId, type RefObject } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type ViewInstance, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ContentEdgeMask, hasNativeContentEdge } from './ContentEdgeMask';
import { useChromeColor } from '../theme/SettingsThemePaint';
import { Glass } from './Glass';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { screenEdgeFade, tabCapsuleHeight } from '../theme/layout';
import { useTheme } from '../theme/theme-context';

export function NavigationCapsule({ style, blurTarget }: {
  style: StyleProp<ViewStyle>;
  blurTarget?: RefObject<ViewInstance | null>;
}) {
  const { colors, effectiveMode } = useTheme();
  const token = effectiveMode === 'light' ? 'glassFill' : 'glassFillStrong';
  const tint = useChromeColor(token);
  return <View pointerEvents="none" style={style}>
    <Glass variant="frosted" bottomTabBase blur blurTarget={blurTarget} radius={tabCapsuleHeight / 2}
      fill={colors[token]} animatedFill={tint ?? undefined} elevated={false} sheen={false} style={StyleSheet.absoluteFill} />
  </View>;
}

/** 只遮住滚动内容。与页面同色，静止时没有一整条顶栏或底栏的色差。 */
export function NavigationBarBackdrop({ bottom = false }: { bottom?: boolean }) {
  const height = screenEdgeFade(useSafeAreaInsets().bottom);
  const { colors } = useTheme();
  const fill = useChromeColor('content') ?? colors.content;
  const id = 'edge' + useId().replace(/[^a-z0-9]/gi, '');
  return <View pointerEvents="none" style={[styles.edge, bottom ? styles.bottom : styles.top, { height }]}>
    {hasNativeContentEdge ?
      <ContentEdgeMask topInset={bottom ? 1 : 0} bottomInset={bottom ? 0 : 1} fadeWidth={height - 1}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: fill }]} />
      </ContentEdgeMask> :
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1={bottom ? '100%' : '0%'} x2="0" y2={bottom ? '0%' : '100%'}>
            {Array.from({ length: 17 }, (_, i) => {
              const t = i / 16;
              const opacity = t < 0.5 ? 1 - 2 * t ** 3 : 1.5 * (1 - t);
              return <Stop key={i} offset={t} stopColor={colors.content} stopOpacity={opacity} />;
            })}
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>}
  </View>;
}

const styles = StyleSheet.create({
  edge: { position: 'absolute', left: 0, right: 0 },
  top: { top: 0 },
  bottom: { bottom: 0 },
});
