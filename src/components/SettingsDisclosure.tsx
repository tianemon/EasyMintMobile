import { useState, type ReactNode } from 'react';
import { Keyboard, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { ChevronIcon } from './icons';
import { fontSize, space, type ThemeColors } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';

/** 首次展开时才加载配置；临时收起保留编辑中的内容。 */
export function SettingsDisclosure({ label, summary, children }: {
  label: string; summary?: ReactNode; children: ReactNode;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [open, setOpen] = useState<boolean>();
  return <>
    <Pressable accessibilityRole="button" accessibilityState={{ expanded: !!open }}
      onPress={() => { Keyboard.dismiss(); setOpen(!open); }}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <Text style={styles.label}>{label}</Text>
      {typeof summary === 'string' ? <Text numberOfLines={1} style={styles.value}>{summary}</Text> : summary}
      <ChevronIcon size={15} direction={open ? 'down' : 'right'} color={colors.textSecondary} />
    </Pressable>
    {open !== undefined && <View style={open ? undefined : styles.hidden}
      accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
      {children}
    </View>}
  </>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 52,
    paddingHorizontal: space.s4, paddingVertical: space.s2, gap: space.s2 },
  label: { color: colors.textPrimary, fontSize: fontSize.base, marginRight: 'auto' },
  value: { flexShrink: 1, textAlign: 'right', fontSize: fontSize.sm, color: colors.textSecondary },
  pressed: { backgroundColor: colors.inputField },
  hidden: { display: 'none' },
});
