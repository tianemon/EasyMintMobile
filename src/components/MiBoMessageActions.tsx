import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, FlatList, Pressable, ScrollView, StyleSheet, useAnimatedValue, View, type ViewInstance } from 'react-native';
import { useReduceMotion } from './useReduceMotion';
import { Text, TextInput } from './Typography';
import type { ComponentProps, ReactNode, RefObject } from 'react';
import { Glass } from './Glass';
import { CopyIcon } from './icons';
import { reactionEmojiData } from '../mibo/reaction-emoji-data';
import { ChevronLeft, CornerDownLeft, Plus, SmilePlus } from 'lucide-react-native';
import { fontSize, radius, space, type ThemeColors } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';

export const replyReactionChoices = ['❤️', '👍', '👎', '‼️', '😂', '✅', '👀', '🔥', '😊', '😮', '🙏'] as const;

// 先测量长按菜单再入场；表情搜索、重新定位和系统偏好更新不重播。
function usePanelEntrance(page: 'menu' | 'quick' | 'expanded' | undefined) {
  const reduceMotion = useReduceMotion();
  const progress = useAnimatedValue(0);
  const previous = useRef<typeof page>(undefined);
  useLayoutEffect(() => {
    if (!page) return;
    if (page !== previous.current) progress.setValue(0);
    previous.current = page;
    if (reduceMotion) { progress.setValue(1); return; }
    const enter = Animated.timing(progress, {
      toValue: 1, duration: 160, easing: Easing.out(Easing.cubic),
      useNativeDriver: true, isInteraction: false,
    });
    enter.start();
    return () => enter.stop();
  }, [progress, page, reduceMotion]);
  return progress;
}

function FrostedMessagePanel({ blurTarget, children, style, contentStyle }: {
  blurTarget: RefObject<ViewInstance | null>; children: ReactNode;
  style?: ComponentProps<typeof Glass>['style'];
  contentStyle?: ComponentProps<typeof Glass>['contentStyle'];
}) {
  const { colors } = useTheme();
  return <Glass variant="frosted" blur blurTarget={blurTarget} intensity={65} radius={radius.lg}
    elevated={false} lens={false} rim="none" sheen={false} fill={colors.reactionPickerFill}
    style={style} contentStyle={contentStyle}>{children}</Glass>;
}

export type MessageMenuPoint = { x: number; y: number };

export function UserMessageMenu({ plugin, point, blurTarget, safeTop, safeBottom, onClose, onQuote, onCopy }: {
  plugin?:ReactNode; point?: MessageMenuPoint; blurTarget: RefObject<ViewInstance | null>; safeTop: number; safeBottom: number;
  onClose: () => void; onQuote?: () => void; onCopy?: () => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [layout, setLayout] = useState<{ width: number; height: number }>();
  const [menu, setMenu] = useState<{ width: number; height: number }>();
  // Measure the rendered labels with their real font scale and only cap against the viewport.
  const maxWidth = Math.max(0, (layout?.width ?? 0) - 2 * space.s4);
  const width = Math.min(menu?.width ?? 0, maxWidth);
  const height = menu?.height ?? 0;
  const left = layout && menu ? Math.max(space.s4, Math.min(
    point ? point.x - width : (layout.width - width) / 2,
    layout.width - width - space.s4,
  )) : space.s4;
  const preferred = !point ? ((layout?.height ?? 0) - height) / 2
    : point.y >= height + safeTop + 18 ? point.y - height - 10 : point.y + 10;
  const top = Math.max(safeTop + 8, Math.min(preferred, (layout?.height ?? 0) - height - safeBottom - 8));
  const entrance = usePanelEntrance(menu ? 'menu' : undefined);
  const fromY = point && top < point.y ? 6 : -6;
  if (!onCopy && !onQuote) return null;
  const action = (label: string, icon: ReactNode, run: () => void) =>
    <Pressable accessibilityRole="button" onPress={() => { onClose(); run(); }}
      style={({pressed}) => [styles.menuAction, pressed && styles.selected]}>{icon}
      <Text style={[styles.moreLabel, styles.menuLabel]}>{label}</Text>
    </Pressable>;
  return <View style={styles.menuOverlay} accessibilityViewIsModal
    onLayout={({nativeEvent:{layout: frame}}) => setLayout(frame)}>
    <Pressable accessibilityLabel="关闭消息菜单" style={StyleSheet.absoluteFill} onPress={onClose} />
    {layout && maxWidth > 0 && <Animated.View style={[styles.userMenu, { left, top, maxWidth, opacity: entrance,
      transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [fromY, 0] }) }] }]}
      onLayout={({nativeEvent:{layout: {width, height}}}) => setMenu(previous =>
        previous?.width === width && previous.height === height ? previous : { width, height })}>
      <FrostedMessagePanel blurTarget={blurTarget} contentStyle={styles.menuContent}>
        {onQuote && action('引用', <CornerDownLeft size={16} color={colors.textPrimary} strokeWidth={1.75} />, onQuote)}
        {onCopy && action('复制', <CopyIcon size={16} color={colors.textPrimary} />, onCopy)}
        {plugin}
      </FrostedMessagePanel>
    </Animated.View>}
  </View>;
}

export function QuoteMessageAction({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel="引用这条消息" hitSlop={5} style={base.action} onPress={onPress}>
    <CornerDownLeft size={14} color={colors.textSecondary} strokeWidth={1.75} />
  </Pressable>;
}

export function ReactionMessageAction({ onPress }: { onPress: () => void }) {
  const { colors } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel="添加表情回应"
    hitSlop={5} style={base.action} onPress={onPress}>
    <SmilePlus size={15} color={colors.textSecondary} strokeWidth={1.6} />
  </Pressable>;
}

const groupLabels: Record<string, string> = {
  'Smileys & Emotion': '笑脸与情绪', 'People & Body': '人物与手势',
  'Animals & Nature': '动物与自然', 'Food & Drink': '食物', 'Travel & Places': '旅行与地点',
  Activities: '活动', Objects: '物品', Symbols: '符号', Flags: '旗帜',
};
const groups = Object.keys(reactionEmojiData);
const allEmoji = Object.values(reactionEmojiData).flat();
const aliases: Record<string, string> = {
  '赞': 'thumbs up', '大拇指': 'thumbs', '红心': 'red heart', '爱心': 'heart',
  '猫': 'cat', '狗': 'dog', '笑': 'smil', '哭': 'cry', '感谢': 'folded hands',
  '庆祝': 'party', '火箭': 'rocket',
};
const COLUMNS = 6;
const ROW_HEIGHT = 44;

export function ReactionPicker({ value, onChange, onClose, blurTarget }: {
  value?: string; onChange: (emoji: string | null) => Promise<boolean>; onClose: () => void;
  blurTarget: RefObject<ViewInstance | null>;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [expanded, setExpanded] = useState(false);
  const entrance = usePanelEntrance(expanded ? 'expanded' : 'quick');
  const [group, setGroup] = useState(groups[0]);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const inFlight = useRef(false);
  const search = query.trim().toLowerCase();
  const rows = useMemo(() => {
    const term = aliases[search] ?? search;
    const matches = search ? allEmoji.filter(([emoji, name]) => emoji.includes(search) || name.includes(term)) : reactionEmojiData[group];
    const result = [];
    for (let i = 0; i < matches.length; i += COLUMNS) result.push(matches.slice(i, i + COLUMNS));
    return result;
  }, [group, search]);

  async function choose(emoji: string | null) {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setError(false);
    try {
      if (await onChange(emoji === value ? null : emoji)) onClose();
      else setError(true);
    } catch { setError(true); }
    finally { inFlight.current = false; setBusy(false); }
  }

  function option(emoji: string, name?: string) {
    return <Pressable key={emoji} accessibilityRole="button" accessibilityLabel={name ? emoji + ' ' + name : emoji}
      accessibilityState={{ selected: emoji === value, disabled: busy }} disabled={busy}
      onPress={() => void choose(emoji)} style={[expanded ? styles.gridOption : styles.option, emoji === value && styles.selected]}>
      <Text style={styles.emoji}>{emoji}</Text>
    </Pressable>;
  }

  return <View style={styles.overlay} accessibilityViewIsModal>
    <Pressable accessibilityLabel="关闭表情选择" style={StyleSheet.absoluteFill} onPress={onClose} />
    <Animated.View style={[styles.panel, !expanded && styles.quickPanel, { opacity: entrance,
      transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [8, 0] }) }] }]}>
      <FrostedMessagePanel blurTarget={blurTarget} style={styles.panel} contentStyle={styles.content}>
        {!expanded ? <>
          <View style={styles.options}>
            {replyReactionChoices.map(emoji => option(emoji))}
            <Pressable accessibilityRole="button" accessibilityLabel="更多表情" style={styles.option}
              onPress={() => setExpanded(true)}>
              <View style={styles.moreCircle}>
                <Plus size={15} color={colors.textPrimary} strokeWidth={1.8} />
              </View>
            </Pressable>
          </View>
        </> : <>
          <View style={styles.search}>
            <Pressable accessibilityRole="button" accessibilityLabel="返回快捷表情" style={styles.back}
              onPress={() => { setExpanded(false); setQuery(''); }}>
              <ChevronLeft size={18} color={colors.textSecondary} strokeWidth={1.8} />
            </Pressable>
            <TextInput value={query} onChangeText={setQuery} placeholder="搜索表情"
              accessibilityLabel="搜索表情" placeholderTextColor={colors.textMuted}
              autoCorrect={false} autoCapitalize="none" maxLength={64} style={styles.searchInput} />
          </View>
          {!search && <ScrollView horizontal keyboardShouldPersistTaps="handled" showsHorizontalScrollIndicator={false}
            style={styles.categories} contentContainerStyle={styles.categoryList}>
            {groups.map(id => <Pressable key={id} accessibilityRole="button" accessibilityState={{selected: group === id}}
              style={[styles.category, group === id && styles.selected]} onPress={() => setGroup(id)}>
              <Text style={[styles.moreLabel, group !== id && styles.inactiveLabel]}>{groupLabels[id]}</Text>
            </Pressable>)}
          </ScrollView>}
          <FlatList key={search ? 'search:' + search : group} data={rows} keyExtractor={row => row[0][0]}
            style={styles.grid} keyboardShouldPersistTaps="handled" initialNumToRender={7} windowSize={5}
            getItemLayout={(_data, index) => ({length: ROW_HEIGHT, offset: ROW_HEIGHT * index, index})}
            renderItem={({item}) => <View style={styles.gridRow}>{item.map(([emoji, name]) => option(emoji, name))}</View>}
            ListEmptyComponent={<Text style={styles.empty}>没有找到相关表情</Text>} />
        </>}
        {(error || !!value) && <View style={styles.footer}>
          {error && <Text accessibilityLiveRegion="polite" style={styles.error}>未能保存表情回应，请重试</Text>}
          {!!value && <Pressable accessibilityRole="button" disabled={busy} style={styles.remove} onPress={() => void choose(null)}>
            <Text style={styles.moreLabel}>移除表情</Text>
          </Pressable>}
        </View>}
      </FrostedMessagePanel>
    </Animated.View>
  </View>;
}

const base = StyleSheet.create({
  action: { width: 26, height: 28, alignItems: 'center', justifyContent: 'center' },
});
const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: { ...StyleSheet.absoluteFill, zIndex: 30, paddingHorizontal: space.s4,
    paddingVertical: space.s4, justifyContent: 'center', alignItems: 'center', backgroundColor: colors.overlay },
  menuOverlay: { ...StyleSheet.absoluteFill, zIndex: 31 },
  userMenu: { position: 'absolute' },
  menuContent: { padding: space.s1 },
  menuLabel: { flexShrink: 1 },
  menuAction: { minHeight: 44, paddingHorizontal: space.s3, borderRadius: radius.lg,
    flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  panel: { width: '100%', maxWidth: 336, maxHeight: '100%', flexShrink: 1 },
  content: { padding: space.s3, flexShrink: 1 },
  quickPanel: { maxWidth: 280 },
  options: { flexDirection: 'row', flexWrap: 'wrap' },
  option: { width: '16.6666%', alignItems: 'center', justifyContent: 'center', height: 40, borderRadius: radius.lg },
  selected: { backgroundColor: colors.surfaceHover },
  emoji: { fontSize: 23 },
  moreCircle: { width: 26, height: 26, borderRadius: 13, backgroundColor: colors.surfaceHover,
    alignItems: 'center', justifyContent: 'center' },
  moreLabel: { fontSize: fontSize.sm, color: colors.textPrimary },
  inactiveLabel: { color: colors.textSecondary },
  search: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  back: { width: 36, height: 42, justifyContent: 'center', alignItems: 'center' },
  searchInput: { flex: 1, height: 42, paddingHorizontal: space.s3, borderRadius: radius.lg,
    backgroundColor: colors.glassFill, color: colors.textPrimary, fontSize: fontSize.body },
  categories: { flexGrow: 0, flexShrink: 0, marginVertical: space.s2 },
  categoryList: { gap: space.s1 },
  category: { borderRadius: radius.lg, paddingHorizontal: space.s2, paddingVertical: space.s2 },
  grid: { height: ROW_HEIGHT * 5, flexGrow: 0, flexShrink: 1 },
  gridRow: { height: ROW_HEIGHT, flexDirection: 'row' },
  gridOption: { width: '16.6667%', height: ROW_HEIGHT, alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg },
  empty: { color: colors.textSecondary, padding: space.s3, textAlign: 'center' },
  footer: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: space.s2 },
  error: { flexShrink: 1, color: colors.danger, fontSize: fontSize.sm },
  remove: { marginLeft: space.s2, padding: space.s2 },
});
