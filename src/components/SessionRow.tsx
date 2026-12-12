import { Pressable, StyleSheet } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { Text } from './Typography';
import { ChevronIcon, iconSize } from './icons';
import type { OpenProject, SessionListItem } from '../protocol/types';
import { formatSessionTime } from '../session/session-time';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, radius, space } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';

type RowActions = {
  onPress: () => void;
  onLongPress: () => void;
};

/** 项目、会话分两页浏览，统一行距和按压区域，用文件夹和字重区分层级。 */
export function ProjectRow({ project, onPress }: { project: OpenProject; onPress: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  return <Pressable accessibilityRole="button" onPress={onPress}
    accessibilityLabel={project.open ? `${project.name}，电脑端已打开` : project.name}
    style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke={colors.textSecondary}
      strokeWidth={1.7} strokeLinecap="round" strokeLinejoin="round">
      <Path d={project.open
        ? 'M2 18V6a2 2 0 0 1 2-2h5l2 2h8a2 2 0 0 1 2 2M2 18l2.5-7h18l-2.6 7.5a2 2 0 0 1-1.9 1.4H4A2 2 0 0 1 2 18Z'
        : 'M2 18V6a2 2 0 0 1 2-2h5l2 2h9a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2Z'} />
    </Svg>
    <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.title, styles.project]}>{project.name}</Text>
    <ChevronIcon size={iconSize.nav} color={colors.textMuted} />
  </Pressable>;
}

/** 不把消息内容或计数重复放在标题下面；长按仍可管理会话。 */
export function SessionRow({ session, onPress, onLongPress }: { session: SessionListItem } & RowActions) {
  const styles = useThemedStyles(makeStyles);
  const time = formatSessionTime(session.updatedAt);
  const title = session.title?.replace(/\s+/g, ' ').trim() || '未命名会话';
  return <Pressable accessibilityRole="button" accessibilityHint="长按管理会话"
    delayLongPress={450} onPress={onPress} onLongPress={onLongPress}
    style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    <Text numberOfLines={1} ellipsizeMode="tail" style={styles.title}>{title}</Text>
    {!!time && <Text numberOfLines={1} style={styles.time}>{time}</Text>}
  </Pressable>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.s3, minHeight: space.s12,
    marginHorizontal: space.s2, paddingHorizontal: chatInset - space.s2,
    paddingVertical: space.s3, borderRadius: radius.lg,
  },
  pressed: { backgroundColor: colors.surfaceHover },
  title: { flex: 1, minWidth: 0, fontSize: fontSize.base, lineHeight: 22, color: colors.textPrimary },
  project: { fontSize: fontSize.md, fontWeight: '600' },
  time: { maxWidth: '44%', fontSize: fontSize.caption, color: colors.textMuted, fontVariant: ['tabular-nums'] },
});
