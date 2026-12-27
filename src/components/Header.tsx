import type { ReactNode, RefObject } from 'react';
import { Animated, StyleSheet, View, type ViewInstance } from 'react-native';
import { Text } from './Typography';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, miboNeutral } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { Glass } from './Glass';
import { useChromeColor } from '../theme/SettingsThemePaint';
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
  leftSlots?: number;
  rightSlots?: number;
  solidSettings?: boolean;
  blurTarget?: RefObject<ViewInstance | null>;
  freezeBackdrop?: boolean;
  onOpenSettings?: () => void;
  chatTint?: boolean;
  contentHeight?: number;
};

// 胶囊只包围可见按钮。固定占位和按钮本身独立，避免标题偏心或触摸区缩小。
function ActionSurface({ slots, end, blurTarget, freezeBackdrop, solid, chatTint }: {
  slots: number; end?: boolean; solid?: boolean; chatTint?: boolean;
} & Pick<HeaderProps, 'blurTarget' | 'freezeBackdrop'>) {
  const { colors } = useTheme();
  const animatedFill = useChromeColor(solid ? 'card' : 'navigationSurface');
  const extra = slots > 1 ? 4 : 0;
  return <View pointerEvents="none" style={[actionStyles.surface, { width: slots * 38 + extra * 2 },
    end ? { right: -extra } : { left: -extra }]}>
    {solid ? <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: animatedFill ?? colors.card }]} />
      : <Glass chatSurface={chatTint} variant={blurTarget ? 'liquid' : 'frosted'} radius={19} elevated={false}
      blur={!!blurTarget} composerOptics={!!blurTarget} blurTarget={blurTarget} intensity={8}
      sheen={false} freezeBackdrop={freezeBackdrop} style={StyleSheet.absoluteFill}
      fill={blurTarget ? colors.liquidClearFill : colors.navigationSurface}
      animatedFill={blurTarget ? undefined : animatedFill} />}
  </View>;
}

// 仅在标题文字下留出阅读区域。空标题不遮挡滑过的聊天内容。
function TitleBacking({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const backgroundColor = useChromeColor('content') ?? colors.content;
  return <Animated.View pointerEvents="box-none" style={[actionStyles.titleBacking, { backgroundColor }]}>
    {children}
  </Animated.View>;
}

/** 统一页头：左右固定留位，标题不会因一侧多一个操作而偏移。 */
export function Header({ title, onBack, left, right, leftSlots = 1, rightSlots, solidSettings, blurTarget, freezeBackdrop, onOpenSettings, chatTint, contentHeight = HEADER_HEIGHT }: HeaderProps) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeHeaderStyles);
  const rightCount = rightSlots ?? (right && onOpenSettings ? 2 : 1);
  const side = [styles.headerSide, (!!left || leftSlots > 1 || rightCount !== 1) && styles.wideSide];
  const backIcon = (color: string) => <ChevronIcon size={HEADER_ICON_SIZE} direction="left" color={color} />;
  const settingsIcon = (color: string) => <GearIcon size={HEADER_ACTION_ICON_SIZE} color={color} strokeWidth={2} />;
  return (
    <View style={[styles.header, { height: contentHeight }]} pointerEvents="box-none">
      <View style={side} pointerEvents="box-none">
        {!!(onBack || left) && <ActionSurface chatTint={chatTint} slots={onBack ? 1 : leftSlots} blurTarget={blurTarget} freezeBackdrop={freezeBackdrop} />}
        {onBack ? <HeaderAction label="返回" onPress={onBack}
          chatIcon={chatTint ? backIcon : undefined} lightIconColor={colors.textPrimary}>
          {!chatTint && backIcon(colors.textPrimary)}
        </HeaderAction> : left}
      </View>
      <View style={styles.titleSlot} pointerEvents="box-none">
        {!!title && <TitleBacking>{typeof title === 'string'
          ? <Text accessibilityRole="header" numberOfLines={1} style={styles.headerTitle}>{title}</Text>
          : title}</TitleBacking>}
      </View>
      <View style={[side, styles.headerRight]} pointerEvents="box-none">
        {rightCount > 0 && !!(right || onOpenSettings) && <ActionSurface end slots={rightCount} chatTint={chatTint} solid={solidSettings && !!onOpenSettings && !right}
          blurTarget={blurTarget} freezeBackdrop={freezeBackdrop} />}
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
  return <PressableScale accessibilityLabel={label} onPress={onPress} hitSlop={{ top: 2, bottom: 2, left: 0, right: 0 }} style={actionStyles.button}>
    {chatIcon ? pressed => chatIcon(effectiveMode === 'dark'
      ? pressed ? colors.chatHeaderIconPressed : colors.chatHeaderIcon
      : lightIconColor ?? colors.chatHeaderIcon) : children}
  </PressableScale>;
}

/** 只有列表从标题下方滚过时才加这一层，避免把标题自身拍进模糊源。 */
export function FloatingHeader({ topInset, blurTarget, below, freezeBackdrop, ...header }: HeaderProps & {
  topInset: number;
  below?: ReactNode;
}) {
  // 通知栏以内才渐隐。横屏或隐藏系统栏时只保留一小段边缘过渡。
  const fade = topInset > 0 ? topInset : 16;
  return <View pointerEvents="box-none" style={[actionStyles.floating, { paddingTop: topInset }]}>
    <NavigationBarBackdrop height={fade} fade={fade} />
    <Header {...header} blurTarget={blurTarget} freezeBackdrop={freezeBackdrop} />
    {below}
  </View>;
}

const actionStyles = StyleSheet.create({
  titleBacking: { maxWidth: '100%', minHeight: 32, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 8, borderRadius: 19 },
  surface: { position: 'absolute', top: 3, height: 38, borderRadius: 19, overflow: 'hidden' },
  button: { width: 38, height: HEADER_HEIGHT },
  floating: { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 1 },
});

const makeHeaderStyles = (colors: ThemeColors) => StyleSheet.create({
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: chatInset },
  wideSide: { width: 76 },
  headerSide: { width: 48, height: HEADER_HEIGHT, flexDirection: 'row', alignItems: 'center' },
  headerRight: { justifyContent: 'flex-end' },
  titleSlot: { flex: 1, minWidth: 0, alignItems: 'center' },
  headerTitle: { maxWidth: '100%', minWidth: 0, textAlign: 'center', fontWeight: '600', fontSize: fontSize.base, color: colors.textPrimary },
});
