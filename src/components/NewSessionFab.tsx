import type { RefObject } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import { Glass } from './Glass';
import { PressableScale } from './PressableScale';
import { listFabGap, listFabSize, tabBarHeight } from '../theme/layout';
import { useTheme } from '../theme/theme-context';
import { NewChatIcon } from './icons';

type NewSessionFabProps = { onPress: () => void; bottomInset?: number; blurTarget?: RefObject<ViewInstance | null> };

/** 会话列表右下角的新建会话悬浮按钮 */
export function NewSessionFab({ onPress, blurTarget, bottomInset = tabBarHeight }: NewSessionFabProps) {
  const { colors } = useTheme();
  return <PressableScale accessibilityLabel="新建会话" onPress={onPress} style={[styles.fab, { bottom: bottomInset + listFabGap }]}>
    <Glass variant="liquid" composerOptics radius={listFabSize / 2} blur={!!blurTarget} blurTarget={blurTarget} intensity={8} sheen={false} elevated={false} fill={colors.liquidClearFill} style={styles.glass}>
      <View style={styles.inner}><NewChatIcon color={colors.floatingActionIcon} /></View>
    </Glass>
  </PressableScale>;
}

const styles = StyleSheet.create({
  fab: { position: 'absolute', right: 28, width: listFabSize, height: listFabSize },
  glass: { width: listFabSize, height: listFabSize },
  inner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
