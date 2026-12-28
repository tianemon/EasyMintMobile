import { Pressable, StyleSheet } from 'react-native';
import { Text } from './Typography';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { fontSize, radius } from '../theme/tokens';
import { useThemedStyles } from '../theme/theme-context';

type ButtonProps = {
  label: string;
  leading?: React.ReactNode;
  onPress: () => void;
  secondary?: boolean;
  danger?: boolean;
  disabled?: boolean;
  compact?: boolean;
  tone?: 'mist';
};

export function Button({ label, leading, onPress, secondary = false, danger = false, disabled = false, compact = false, tone }: ButtonProps) {
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  const mist = tone === 'mist' && !secondary && !danger;
  return (
    <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={({ pressed }) => [styles.button, !!leading && styles.withIcon, compact && styles.compact, secondary && styles.buttonSecondary,
        danger && !secondary && styles.buttonDanger,
        mist && (disabled ? styles.buttonSecondary : styles.buttonMist),
        (pressed || (disabled && !mist)) && commonStyles.dim]}>
      {leading}
      <Text style={[styles.buttonText, compact && styles.compactText, secondary && styles.buttonSecondaryText, secondary && danger && styles.outlineDangerText,
        mist && (disabled ? styles.buttonMistDisabledText : styles.buttonMistText)]}>{label}</Text>
    </Pressable>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  button: { minHeight: 46, paddingHorizontal: 18, borderRadius: radius.lg, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  withIcon: { flexDirection: "row", gap: 8 },
  compact: { minHeight: 38, paddingHorizontal: 12 },
  compactText: { fontSize: fontSize.sm, fontWeight: '600' },
  buttonSecondary: { backgroundColor: colors.inputField },
  buttonMist: { backgroundColor: colors.settingsActionFill },
  buttonMistText: { color: colors.settingsActionText },
  buttonMistDisabledText: { color: colors.textMuted },
  buttonDanger: { backgroundColor: colors.danger },
  buttonText: { color: colors.textInverse, fontWeight: '700', fontSize: fontSize.base },
  buttonSecondaryText: { color: colors.textSecondary },
  outlineDangerText: { color: colors.danger },
});
