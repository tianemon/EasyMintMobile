import { useId, type RefObject } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type ViewInstance, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ContentEdgeMask, hasNativeContentEdge } from './ContentEdgeMask';
import { useChromeColor } from '../theme/SettingsThemePaint';
import { Glass } from './Glass';
import { chatFade, tabCapsuleHeight } from '../theme/layout';
import { useTheme } from '../theme/theme-context';

const FADE = 22;

export function NavigationCapsule({ style, blurTarget }: {
  style: StyleProp<ViewStyle>;
  blurTarget?: RefObject<ViewInstance | null>;
}) {
  const tint = useChromeColor('glassFillStrong');
  return <View pointerEvents="none" style={style}>
    <Glass variant="frosted" blur blurTarget={blurTarget} radius={tabCapsuleHeight / 2}
      animatedFill={tint ?? undefined} elevated={false} sheen={false} style={StyleSheet.absoluteFill} />
  </View>;
}

/** 只遮住滚动内容。与页面同色，静止时没有一整条顶栏或底栏的色差。 */
export function NavigationBarBackdrop({ height, bottom = false, fade = FADE }: { height: number; bottom?: boolean; fade?: number }) {
  const { colors } = useTheme();
  const fill = useChromeColor('content') ?? colors.content;
  const id = 'edge' + useId().replace(/[^a-z0-9]/gi, '');
  return <View pointerEvents="none" style={[styles.edge, bottom ? styles.bottom : styles.top, { height }]}>
    {hasNativeContentEdge ?
      <ContentEdgeMask topInset={bottom ? 1 : 0} bottomInset={bottom ? 0 : 1} fadeWidth={fade - 1}>
        <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: fill }]} />
      </ContentEdgeMask> :
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id={id} x1="0" y1={bottom ? '100%' : '0%'} x2="0" y2={bottom ? '0%' : '100%'}>
            <Stop offset={Math.max(0, 1 - fade / height)} stopColor={colors.content} />
            <Stop offset="1" stopColor={colors.content} stopOpacity={0} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>}
  </View>;
}

/** 放在消息所在的键盘平面内，渐隐起点和玻璃下沿随键盘一起移动。 */
export function ChatBottomFade({ bottom }: { bottom: number }) {
  const { height, fade } = chatFade(bottom);
  return <NavigationBarBackdrop height={height} fade={fade} bottom />;
}

const styles = StyleSheet.create({
  edge: { position: 'absolute', left: 0, right: 0 },
  top: { top: 0 },
  bottom: { bottom: 0 },
});
