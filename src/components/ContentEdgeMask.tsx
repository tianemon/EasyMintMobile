import type { PropsWithChildren } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import type { ViewProps } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

const NativeContentEdge = Platform.OS === 'android' && Number(Platform.Version) >= 33 && requireOptionalNativeModule('MintLens')
  ? requireNativeViewManager<ViewProps & { topInset: number; bottomInset: number; fadeWidth?: number }>('MintLens', 'ContentEdge')
  : null;

export const hasNativeContentEdge = !!NativeContentEdge;

/** 独立的内容渐隐层，不改变输入框原生玻璃或前景控件。 */
export function ContentEdgeMask({ topInset, bottomInset, fadeWidth = 22, children }: PropsWithChildren<{ topInset: number; bottomInset: number; fadeWidth?: number }>) {
  return NativeContentEdge
    ? <NativeContentEdge style={styles.fill} topInset={topInset} bottomInset={bottomInset} fadeWidth={fadeWidth}>{children}</NativeContentEdge>
    : <View style={styles.fill}>{children}</View>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
