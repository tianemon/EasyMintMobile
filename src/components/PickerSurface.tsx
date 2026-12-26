import { createContext, useContext } from 'react';
import type { ReactNode, RefObject } from 'react';
import { Platform, StyleSheet, View, type ViewInstance } from 'react-native';
import type { StyleProp, ViewStyle } from 'react-native';
import { Glass } from './Glass';
import { useTheme } from '../theme/theme-context';

/** Only model / voice pickers use this material; other menus keep their appearance. */
export const PickerBlurTarget = createContext<RefObject<ViewInstance | null> | undefined>(undefined);
export function PickerSurface({ children, style, contentStyle, target, neutral = false, radius = 16 }: {
  children: ReactNode; style?: StyleProp<ViewStyle>; contentStyle?: StyleProp<ViewStyle>;
  target?: RefObject<ViewInstance | null>; neutral?: boolean; radius?: number;
}) {
  const inherited = useContext(PickerBlurTarget);
  const blurTarget = target ?? inherited;
  const { effectiveMode, colors } = useTheme();
  const canBlur = Platform.OS === 'ios' || (Platform.OS === 'android' && Number(Platform.Version) >= 31 && !!blurTarget);
  const alpha = canBlur ? 0.88 : 0.98;
  const fill = neutral ? colors.voicePickerSurface + Math.round(alpha * 255).toString(16) : effectiveMode === 'dark' ? `rgba(31,33,37,${alpha})` : `rgba(250,251,252,${alpha})`;
  return <View style={[{ borderRadius: radius, overflow: 'hidden' }, style]}>
    <View pointerEvents="none" style={StyleSheet.absoluteFill}><Glass variant="frosted" blur={canBlur} blurTarget={blurTarget} intensity={55} fill={fill}
      radius={radius} elevated={false} rim="hairline" style={StyleSheet.absoluteFill} /></View>
    <View style={contentStyle}>{children}</View>
  </View>;
}
