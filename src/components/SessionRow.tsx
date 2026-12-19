import { Pressable, StyleSheet, View } from 'react-native';
import { Folder, FolderOpen, LoaderCircle } from 'lucide-react-native';
import { Text } from './Typography';
import { ChevronIcon, iconSize, SpinIcon } from './icons';
import type { OpenProject, SessionListItem } from '../protocol/types';
import { formatSessionTime } from '../session/session-time';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, radius, space } from '../theme/tokens';
import { useReduceMotion } from './useReduceMotion';
import { useTheme, useThemedStyles } from '../theme/theme-context';

type RowActions = {
  onPress: () => void;
  onLongPress: () => void;
};

/** 项目、会话分两页浏览，统一行距和按压区域，用文件夹和字重区分层级。 */
export function ProjectRow({ project, onPress }: { project: OpenProject; onPress: () => void }) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const ProjectFolder = project.open ? FolderOpen : Folder;
  return <Pressable accessibilityRole="button" onPress={onPress}
    accessibilityLabel={project.open ? `${project.name}，电脑端已打开` : project.name}
    style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    <ProjectFolder size={20} color={colors.textSecondary} strokeWidth={1.7} />
    <Text numberOfLines={1} ellipsizeMode="tail" style={[styles.title, styles.project]}>{project.name}</Text>
    <ChevronIcon size={iconSize.nav} color={colors.textMuted} />
  </Pressable>;
}

/** 不把消息内容或计数重复放在标题下面；长按仍可管理会话。 */
export function SessionRow({ session, running = false, onPress, onLongPress }: {
  session: SessionListItem; running?: boolean;
} & RowActions) {
  const styles = useThemedStyles(makeStyles);
  const time = formatSessionTime(session.updatedAt);
  const title = session.title?.replace(/\s+/g, ' ').trim() || '未命名会话';
  return <Pressable accessibilityRole="button" accessibilityHint="长按管理会话"
    accessibilityState={running ? { busy: true } : undefined}
    accessibilityLabel={running ? [title, '正在执行', time].filter(Boolean).join('，') : undefined}
    delayLongPress={450} onPress={onPress} onLongPress={onLongPress}
    style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    <Text numberOfLines={1} ellipsizeMode="tail" style={styles.title}>{title}</Text>
    <View style={styles.meta}>
      <View pointerEvents="none" style={styles.activity} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        {running && <RunningGlyph />}
      </View>
      {!!time && <Text numberOfLines={1} style={styles.time}>{time}</Text>}
    </View>
  </Pressable>;
}

const statusSize = 14;
function RunningGlyph() {
  const reduced = useReduceMotion();
  const { colors } = useTheme();
  return reduced ? <LoaderCircle size={statusSize} color={colors.accent} strokeWidth={2.5} />
    : <SpinIcon size={statusSize} color={colors.accent} />;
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
  meta: { flexShrink: 0, maxWidth: '44%', flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  activity: { width: statusSize, height: statusSize },
  time: { flexShrink: 1, fontSize: fontSize.caption, color: colors.textMuted, fontVariant: ['tabular-nums'] },
});
