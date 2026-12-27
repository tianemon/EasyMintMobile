import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { ChevronIcon } from './icons';
import type { ThemeColors } from '../theme/tokens';
import { fontSize, radius } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import type { ConnectionStatus } from '../types';

type ProjectTitleProps = {
  name: string;
  status: ConnectionStatus;
  onPress: () => void;
};

/** 标题栏中部的当前项目名（点击回项目列表） */
export function ProjectTitle({ name, onPress }: ProjectTitleProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${name}，切换项目`} onPress={onPress}
    hitSlop={4} style={({ pressed }) => [styles.projectTitleButton, pressed && styles.pressed]}>
    <Text numberOfLines={1} style={styles.projectTitleText}>{name}</Text>
    <ChevronIcon size={12} direction="down" color={colors.projectChevron} />
  </Pressable>;
}

/** 标题栏右侧的电脑连接指示灯 */
export function ConnectionIndicator({ status }: { status: ConnectionStatus }) {
  const styles = useThemedStyles(makeStyles);
  const label = status === 'connected' ? '电脑已连接' : status === 'connecting' ? '正在连接电脑' : '电脑已断开';
  return <View accessibilityLabel={label} style={styles.connectionIndicator}>
    <View style={[styles.connectionLight, status === 'connected' ? styles.connectionLightOn : status === 'connecting' ? styles.connectionLightPending : styles.connectionLightOff]} />
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  projectTitleButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 36, maxWidth: '100%' },
  projectTitleText: { flexShrink: 1, color: colors.textPrimary, fontWeight: '600', fontSize: fontSize.base },
  pressed: { opacity: 0.64 },
  connectionIndicator: { minWidth: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end' },
  connectionLight: { width: 9, height: 9, borderRadius: radius.full },
  connectionLightOn: { backgroundColor: colors.settingsConnected },
  connectionLightPending: { backgroundColor: colors.warning },
  connectionLightOff: { backgroundColor: colors.dotGray },
});
