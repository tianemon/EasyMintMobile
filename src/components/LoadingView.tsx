import type { ReactNode } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { fontSize } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';

/** 全屏加载态：可带转圈、副标题与一个操作按钮（重试等） */
export function LoadingView({ title, subtitle, spinner = false, action }: {
  title: string;
  subtitle?: string;
  spinner?: boolean;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  return <View style={styles.loadingTransition}>
    {spinner && <ActivityIndicator color={colors.accent} />}
    <Text style={styles.loadingTitle}>{title}</Text>
    {!!subtitle && <Text style={commonStyles.muted}>{subtitle}</Text>}
    {action}
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  loadingTransition: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 28, gap: 11, backgroundColor: 'transparent' },
  loadingTitle: { color: colors.textPrimary, fontSize: fontSize.title, fontWeight: '700' },
});
