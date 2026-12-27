import { useId } from 'react';
import { Animated, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { ContentEdgeMask, hasNativeContentEdge } from './ContentEdgeMask';
import { useChromeColor } from '../theme/SettingsThemePaint';
import { chatFade } from '../theme/layout';
import { useTheme } from '../theme/theme-context';

const FADE = 22;

// 保留原底栏的叠色，只在三颗按钮所在的胶囊内绘制。底色隔开滚动内容。
export function NavigationCapsule({ style }: { style: StyleProp<ViewStyle> }) {
  const { colors } = useTheme();
  const base = useChromeColor('content') ?? colors.content;
  const tint = useChromeColor('glassFillStrong') ?? colors.glassFillStrong;
  return <Animated.View pointerEvents="none" style={[style, { backgroundColor: base }]}>
    <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: tint }]} />
  </Animated.View>;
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

/** 放在消息所在的键盘平面内，玻璃采样的是已经渐隐的消息。 */
export function ChatBottomFade({ dock, bottom }: { dock: number; bottom: number }) {
  const { height, fade } = chatFade(dock, bottom);
  return <NavigationBarBackdrop height={height} fade={fade} bottom />;
}

const styles = StyleSheet.create({
  edge: { position: 'absolute', left: 0, right: 0 },
  top: { top: 0 },
  bottom: { bottom: 0 },
});
