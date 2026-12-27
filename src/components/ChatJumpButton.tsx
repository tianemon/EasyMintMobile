import type { RefObject } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import { Glass } from './Glass';
import { ChevronIcon } from './icons';
import { PressableScale } from './PressableScale';
import { chatInset, darkColors, lightColors } from '../theme/tokens';
import { useTheme } from '../theme/theme-context';

const SIZE = 40;

/** Keep the jump button outside its own blur target, even though it floats over the list. */
export function ChatJumpButton({ blurTarget, bottom, onPress, align = 'center' }: {
  blurTarget: RefObject<ViewInstance | null>;
  bottom: number;
  onPress: () => void;
  align?: 'center' | 'end';
}) {
  const { colors, effectiveMode } = useTheme();
  const arrowColor = (effectiveMode === 'dark' ? lightColors : darkColors).miboReplyBubbleBg;
  return <View pointerEvents="box-none" style={[styles.lane, { bottom }, align === 'end' && styles.end]}>
    <PressableScale accessibilityLabel="回到底部" hitSlop={4} onPress={onPress} style={styles.button}>
      <Glass chatSurface variant="liquid" blur composerOptics blurTarget={blurTarget} radius={SIZE / 2} intensity={8}
        sheen={false} elevated={false} fill={colors.liquidClearFill} style={styles.button}>
        <View style={styles.icon}><ChevronIcon size={18} direction="down" color={arrowColor} /></View>
      </Glass>
    </PressableScale>
  </View>;
}

const styles = StyleSheet.create({
  lane: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  end: { alignItems: 'flex-end', paddingRight: chatInset },
  button: { width: SIZE, height: SIZE },
  icon: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
