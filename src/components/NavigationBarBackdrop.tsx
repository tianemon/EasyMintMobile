import type { RefObject } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import { useChromeColor } from '../theme/SettingsThemePaint';
import { Glass } from './Glass';

/** Shared background for the top header and the bottom navigation bar. */
export function NavigationBarBackdrop({ blurTarget, height, freezeSampling }: {
  blurTarget?: RefObject<ViewInstance | null>;
  height?: number;
  freezeSampling?: boolean;
}) {
  const animatedFill = useChromeColor('glassFillStrong');
  return <View pointerEvents="none" style={[StyleSheet.absoluteFill, height === undefined ? undefined : { height }]}>
    <Glass animatedFill={animatedFill} blur blurTarget={blurTarget} freezeBackdrop={freezeSampling} radius={0} intensity={42} elevated={false} style={styles.fill} />
  </View>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
