import type { PropsWithChildren } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import type { ViewProps } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

const NativeContentEdge = Platform.OS === 'android' && Number(Platform.Version) >= 33 && requireOptionalNativeModule('MintLens')
  ? requireNativeViewManager<ViewProps & { topInset: number; bottomInset: number }>('MintLens', 'ContentEdge')
  : null;

/** Only wrap scrollable content. Do not include an ambient background or controls. */
export function ContentEdgeMask({ topInset, bottomInset, children }: PropsWithChildren<{ topInset: number; bottomInset: number }>) {
  return NativeContentEdge
    ? <NativeContentEdge style={styles.fill} topInset={topInset} bottomInset={bottomInset}>{children}</NativeContentEdge>
    : <View style={styles.fill}>{children}</View>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
