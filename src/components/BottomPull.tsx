import type { PropsWithChildren } from 'react';
import { Platform, StyleSheet, View, type ViewProps } from 'react-native';
import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

type PullProps = { inverted?: boolean; pullEnabled?: boolean };
const NativePull = Platform.OS === 'android'
  && requireOptionalNativeModule<{ supportsBottomPull?: boolean }>('MintLens')?.supportsBottomPull
  ? requireNativeViewManager<ViewProps & PullProps>('MintLens', 'BottomPull')
  : null;

// 旧开发包没有新视图时保留系统反馈；iOS 使用自己的 UIScrollView 弹性。
export const hasChatScrollChain = !!NativePull;
export const listOverScrollMode = NativePull ? 'never' : undefined;

/** 只包住滚动区域，让标题、输入框和悬浮按钮保持静止。 */
export function BottomPull({ inverted = false, pullEnabled = true, children }: PropsWithChildren<PullProps>) {
  return NativePull
    ? <NativePull style={styles.fill} inverted={inverted} pullEnabled={pullEnabled}>{children}</NativePull>
    : <View style={styles.fill}>{children}</View>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
