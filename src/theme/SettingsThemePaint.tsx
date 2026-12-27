import { createContext, useContext, useMemo, type ComponentProps, type ReactNode } from 'react';
import type { Animated } from 'react-native';
import { Glass } from '../components/Glass';
import { Text } from '../components/Typography';
import { useTheme, useThemeTransition } from './theme-context';
import { mistPalettes, themeSteps } from './theme-palettes';
import type { ThemeColors } from './tokens';

const VisibleSettings = createContext(false);

export function SettingsThemePaint({ visible, children }: { visible: boolean; children: ReactNode }) {
  return <VisibleSettings.Provider value={visible}>{children}</VisibleSettings.Provider>;
}

export function SettingsText({ tone, style, ...props }: ComponentProps<typeof Text> & { tone: keyof ThemeColors }) {
  const { colors } = useTheme();
  return <Text {...props} style={[style, { color: colors[tone] }]} />;
}

export function useSettingsColorProgress() {
  const visible = useContext(VisibleSettings);
  const transition = useThemeTransition();
  return visible && transition?.active ? transition.progress : null;
}

export function useSettingsColor(token: keyof ThemeColors) {
  return useInterpolatedColor(token, useSettingsColorProgress());
}

export function useChromeColor(token: keyof ThemeColors) {
  const transition = useThemeTransition();
  return useInterpolatedColor(token, transition?.active ? transition.progress : null);
}

function useInterpolatedColor(token: keyof ThemeColors, progress: Animated.Value | null) {
  return useMemo(() => progress?.interpolate({
    inputRange: [0, 1], outputRange: [mistPalettes[0][token], mistPalettes[themeSteps][token]], extrapolate: 'clamp',
  }), [progress, token]);
}

export function SettingsGlass(props: ComponentProps<typeof Glass>) {
  const animatedFill = useSettingsColor('glassFillStrong');
  return <Glass {...props} animatedFill={animatedFill} />;
}
