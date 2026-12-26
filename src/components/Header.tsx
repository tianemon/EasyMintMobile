import type { ReactNode, RefObject } from 'react';
import { StyleSheet, View, type ViewInstance } from 'react-native';
import { Text } from './Typography';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, miboNeutral } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { NavigationBarBackdrop } from './NavigationBarBackdrop';
import { ChevronIcon, GearIcon } from './icons';
import { PressableScale } from './PressableScale';

/** 标题和操作的内容高度，不含状态栏安全区。 */
export const HEADER_HEIGHT = 44;
export const HEADER_ICON_SIZE = 18;
export const HEADER_ACTION_ICON_SIZE = 20;

type HeaderProps = {
  title?: ReactNode;
  onBack?: () => void;
  left?: ReactNode;
  right?: ReactNode;
  rightSlots?: number;
  onOpenSettings?: () => void;
  chatTint?: boolean;
  contentHeight?: number;
};

/** 统一页头：左右固定留位，标题不会因一侧多一个操作而偏移。 */
export function Header({ title, onBack, left, right, rightSlots, onOpenSettings, chatTint, contentHeight = HEADER_HEIGHT }: HeaderProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeHeaderStyles);
  const backIcon = (color: string) => <ChevronIcon size={HEADER_ICON_SIZE} direction="left" color={color} />;
  const settingsIcon = (color: string) => <GearIcon size={HEADER_ACTION_ICON_SIZE} color={color} strokeWidth={2} />;
  return (
    <View style={[styles.header, { height: contentHeight }]} pointerEvents="box-none">
      <View style={styles.headerSide} pointerEvents="box-none">
        {onBack ? <HeaderAction label="返回" onPress={onBack}
          chatIcon={chatTint ? backIcon : undefined} lightIconColor={colors.textPrimary}>
          {!chatTint && backIcon(colors.textPrimary)}
        </HeaderAction> : left}
      </View>
      {typeof title === 'string'
        ? <Text accessibilityRole="header" numberOfLines={1} style={styles.headerTitle}>{title}</Text>
        : <View style={styles.titleSlot} pointerEvents="box-none">{title}</View>}
      <View style={[styles.headerSide, styles.headerRight,rightSlots!==undefined&&{width:38*rightSlots}]} pointerEvents="box-none">
        {right}
        {onOpenSettings && <HeaderAction label="设置" onPress={onOpenSettings} chatIcon={settingsIcon}
          lightIconColor={miboNeutral.light.textSecondary} />}
      </View>
    </View>
  );
}

export function HeaderAction({ label, onPress, children, chatIcon, lightIconColor }: {
  label: string;
  onPress: () => void;
  children?: ReactNode;
  chatIcon?: (color: string) => ReactNode;
  lightIconColor?: string;
}) {
  const { colors, effectiveMode } = useTheme();
  return <PressableScale accessibilityLabel={label} onPress={onPress} hitSlop={4} style={actionStyles.button}>
    {chatIcon ? pressed => chatIcon(effectiveMode === 'dark'
      ? pressed ? colors.chatHeaderIconPressed : colors.chatHeaderIcon
      : lightIconColor ?? colors.chatHeaderIcon) : children}
  </PressableScale>;
}

/** 只有列表从标题下方滚过时才加这一层，避免把标题自身拍进模糊源。 */
export function FloatingHeader({ topInset, blurTarget, below, freezeBackdrop, ...header }: HeaderProps & {
  topInset: number;
  blurTarget: RefObject<ViewInstance | null>;
  below?: ReactNode;
  freezeBackdrop?: boolean;
}) {
  return <View pointerEvents="box-none" style={[actionStyles.floating, { paddingTop: topInset }]}>
    <NavigationBarBackdrop blurTarget={blurTarget} height={topInset + (header.contentHeight ?? HEADER_HEIGHT)} freezeSampling={freezeBackdrop} />
    <Header {...header} />
    {below}
  </View>;
}

const actionStyles = StyleSheet.create({
  button: { width: 38, height: HEADER_HEIGHT },
  floating: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 },
});

const makeHeaderStyles = (colors: ThemeColors) => StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: chatInset - 4 },
  headerSide: { width: 76, flexDirection: 'row', alignItems: 'center' },
  headerRight: { justifyContent: 'flex-end' },
  titleSlot: { flex: 1, minWidth: 0, alignItems: 'center' },
  headerTitle: { flex: 1, minWidth: 0, textAlign: 'center', fontWeight: '600', fontSize: fontSize.base, color: colors.textPrimary },
});
