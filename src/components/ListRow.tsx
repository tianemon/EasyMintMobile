import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, radius, space } from '../theme/tokens';
import { useThemedStyles } from '../theme/theme-context';
import { ChevronIcon, iconSize } from './icons';

type ListRowProps = {
  title: string;
  subtitle?: string;
  titleLines?: number;
  subtitleLines?: number;
  /** 标题左侧标记（钉住 / 归档等图标） */
  leading?: ReactNode;
  onPress: () => void;
  /** 传入时长按弹出会话操作（列表行 450ms） */
  onLongPress?: () => void;
  /** 无边框变体：透明底、无描边、无圆角 */
  flat?: boolean;
};

/** 列表行（项目 / 会话通用）：标题 + 副标题 + 右箭头 */
export function ListRow({ title, subtitle, titleLines, subtitleLines, leading, onPress, onLongPress, flat = false }: ListRowProps) {
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  return <Pressable delayLongPress={onLongPress ? 450 : undefined}
    style={({ pressed }) => [styles.row, flat && styles.rowFlat, pressed && styles.rowFlatPressed]}
    onPress={onPress} onLongPress={onLongPress}>

    <View style={styles.rowGrow}>
      <View style={styles.rowTitleLine}>
        {!!leading && leading}
        <Text numberOfLines={titleLines} style={styles.rowTitle}>{title}</Text>
      </View>
      <Text numberOfLines={subtitleLines} style={commonStyles.muted}>{subtitle}</Text>
    </View>
    <ChevronIcon size={iconSize.nav} />
  </Pressable>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', borderRadius: radius.lg, backgroundColor: colors.card, padding: space.s4, gap: space.s3 },
  rowFlat: { backgroundColor: 'transparent', borderRadius: 0, paddingHorizontal: chatInset, paddingVertical: 14 },
  rowFlatPressed: { backgroundColor: colors.surfaceAlt },
  rowGrow: { flex: 1, gap: space.s1 },
  rowTitleLine: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  rowTitle: { flexShrink: 1, fontSize: fontSize.md, fontWeight: '600', color: colors.textPrimary },
});
