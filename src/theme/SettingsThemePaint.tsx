import { createContext, useContext, useMemo, useSyncExternalStore, type ComponentProps, type ReactNode } from 'react';
import { unstable_batchedUpdates, type Animated } from 'react-native';
import { Glass } from '../components/Glass';
import { Text } from '../components/Typography';
import { useTheme, useThemeTransition } from './theme-context';
import { mistPalettes, themeSteps } from './theme-palettes';
import type { ThemeColors } from './tokens';

const VisibleSettings = createContext(false);

export function SettingsThemePaint({ visible, children }: { visible: boolean; children: ReactNode }) {
  return <VisibleSettings.Provider value={visible}>{children}</VisibleSettings.Provider>;
}

const noSubscribe = () => () => {};
const idle = () => -1;
const foregroundSplit = 0.58;

// Text foreground is an attributed string on Android, not a reliable native Animated prop.
// Keep the old text readable as the surfaces blend; switch to the other endpoint only
// near the middle. The listener may receive native samples, but React only paints on a crossing.
const frameSources = new WeakMap<Animated.Value, {
  subscribe: (notify: () => void) => () => void; snapshot: () => number; prime: (value: number) => void;
}>();
function textFrames(progress: Animated.Value, initial: number) {
  const cached = frameSources.get(progress);
  if (cached) { cached.prime(initial); return cached; }
  const listeners = new Set<() => void>();
  let current = initial;
  let id: string | undefined;
  const source = {
    snapshot: () => current,
    prime(value: number) { if (!listeners.size) current = value; },
    subscribe(notify: () => void) {
      listeners.add(notify);
      id ??= progress.addListener(({ value }) => {
        const next = value >= foregroundSplit ? themeSteps : 0;
        if (current === next) return;
        current = next;
        unstable_batchedUpdates(() => {
          for (const update of listeners) update();
        }, undefined);
      });
      return () => {
        listeners.delete(notify);
        if (listeners.size || id === undefined) return;
        progress.removeListener(id);
        id = undefined;
      };
    },
  };
  frameSources.set(progress, source);
  return source;
}

export function SettingsText({ tone, style, ...props }: ComponentProps<typeof Text> & { tone: keyof ThemeColors }) {
  const progress = useSettingsColorProgress();
  const { effectiveMode } = useTheme();
  const frames = progress && textFrames(progress, effectiveMode === 'dark' ? themeSteps : 0);
  const frame = useSyncExternalStore(frames?.subscribe ?? noSubscribe, frames?.snapshot ?? idle);
  return <Text {...props} style={[style, frame >= 0 && { color: mistPalettes[frame][tone] }]} />;
}

export function useSettingsColorProgress() {
  const visible = useContext(VisibleSettings);
  const transition = useThemeTransition();
  return visible && transition?.active ? transition.progress : null;
}

export function useSettingsColor(token: keyof ThemeColors) {
  const progress = useSettingsColorProgress();
  return useMemo(() => progress?.interpolate({
    inputRange: [0, 1], outputRange: [mistPalettes[0][token], mistPalettes[themeSteps][token]], extrapolate: 'clamp',
  }), [progress, token]);
}

export function SettingsGlass(props: ComponentProps<typeof Glass>) {
  const animatedFill = useSettingsColor('glassFillStrong');
  const animatedRim = useSettingsColor('glassRim');
  return <Glass {...props} animatedFill={animatedFill} animatedRim={animatedRim} />;
}
