import { BottomPull, hasChatScrollChain, listOverScrollMode } from './BottomPull';
import { memo, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { FlatList, Image, Platform, Pressable, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { Forward } from 'lucide-react-native';
import type { ListRenderItemInfo } from 'react-native';
import type { Ref } from 'react';
import { CHAT_AUTO_FOLLOW_THRESHOLD, chatHistoryAnchor, isAwayFromChatBottom, type ChatScrollActions } from '../session/chat-scroll';
import type { DisplayMessage } from '../session/messages';
import { describeProcessItem } from '../session/tools';
import type { DisplayRow } from '../session/turns';
import { buildRows } from '../session/turns';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, radius, space } from '../theme/tokens';
import { useThemedStyles } from '../theme/theme-context';
import { MintStatus } from './MintStatus';
import { MarkdownView } from './markdown/MarkdownView';
import { SystemCard } from './SystemCard';
import { TurnRow } from './TurnView';

/** 用户气泡正文封顶行数（桌面端 UserMessageText 同规格：12 行 + 0.5px 亚像素补偿） */
const USER_MAX_LINES = 12;
const USER_LINE_HEIGHT = 22;
/** 粗估每行可容纳的字符数（CJK 15px、气泡宽约 88% 屏宽时约 18 字），只用来判断要不要上滚动 */
const CHARS_PER_LINE = 18;

/**
 * 超长提问：默认封顶 12 行（桌面端 UserMessageText 同规格），点「展开全文」看完整内容。
 *
 * 这里刻意**不用内层 ScrollView**：气泡宽度是按内容撑开的（alignSelf: flex-end），
 * 嵌一个纵向 ScrollView 会让宽度依赖内容、内容又依赖宽度，落成 1 字一行的长条；
 * 而且内层滚动要在手势期间锁住外层列表，短消息按住拖动就滚不动列表了。
 * 折叠 + 展开既能看全，又不碰手势。
 */
function UserText({ text }: { text: string }) {
  const styles = useThemedStyles(makeStyles);
  const [expanded, setExpanded] = useState(false);
  const long = needsScroll(text);
  return <>
    <View style={long && !expanded ? styles.clippedUser : undefined}>
      <MarkdownView text={text} user />
    </View>
    {long && <Pressable onPress={() => setExpanded((value) => !value)} hitSlop={6}>
      <Text style={styles.expandToggle}>{expanded ? '收起' : '展开全文'}</Text>
    </Pressable>}
  </>;
}

/**
 * 是否超出 12 行。
 *
 * 内层滚动会在手势期间锁住外层列表，对**本来就不滚**的短消息是纯损失，
 * 所以先用字符数粗估，只在确实超长时才给折叠入口。
 */
function needsScroll(text: string): boolean {
  let lines = 0;
  for (const paragraph of text.split('\n')) {
    lines += Math.max(1, Math.ceil(paragraph.length / CHARS_PER_LINE));
    if (lines > USER_MAX_LINES) return true;
  }
  return false;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  wrap: { flex: 1 },
  // 左右与状态行/输入卡共用 chatInset（左边界一条线）。
  // 上下 8 = 桌面端消息滚动容器的 `pb-2`：最后一条消息到状态行的呼吸就是这 8px，
  // 再叠状态行自己的 26px 高度，状态行与输入卡之间不再要额外边距（桌面端 .input-card 同样没有上边距）。
  // inverted 列表的 contentContainer 会被整体翻转，上下同值才不受影响。
  content: { paddingHorizontal: chatInset, paddingVertical: space.s2 },
  /**
   * ⚠ 行与气泡必须显式 flexGrow: 0 / flexShrink: 0 —— 它们是"按内容定高"的，不能参与弹性分配。
   *
   * 这是长会话空白块的根因：RN 的 ScrollView 默认带 `flexGrow: 1, flexShrink: 1`
   * （ScrollView.js 的 baseVertical/baseHorizontal），行内凡出现 ScrollView 就会被 Yoga
   * 按弹性项伸展，把整行撑到畸形高度（实测单行 267030px，比整个列表的内容高还多），
   * 表现为一片盖住消息、翻不回去的空白。
   */
  row: { flexGrow: 0, flexShrink: 0, paddingBottom: space.s3 },
  // 尾部条带内部不再加左右边距：列表内容容器已经给了 chatInset，两块各自贴在这条线上
  tail: { flexGrow: 0, flexShrink: 0 },
  bubble: { flexGrow: 0, flexShrink: 0, maxWidth: '88%', padding: 13, borderRadius: radius.lg },
  userBubble: { alignSelf: 'flex-end', backgroundColor: colors.userBubbleBg },
  forwardLabel: { alignSelf: 'flex-end', flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 4 },
  clippedUser: {maxHeight: USER_MAX_LINES * USER_LINE_HEIGHT, overflow: 'hidden'},
  expandToggle: { color: colors.userBubbleText, fontSize: fontSize.caption, opacity: 0.75, marginTop: 4 },
  attachments: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  attachmentImage: { width: 92, height: 92, borderRadius: radius.lg, backgroundColor: colors.surfaceAlt },
  attachmentDoc: { width: 92, minHeight: 52, padding: 8, borderRadius: radius.lg, backgroundColor: colors.surfaceAlt, justifyContent: 'center' },
  attachmentName: { color: colors.textPrimary, fontSize: fontSize.caption, textAlign: 'center' },
  /** 轻档标记：桌面端在气泡**下方**（ChatPanel.tsx:3655-3657），不是塞在气泡里 */
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 3, justifyContent: 'flex-end' },
  badge: { paddingHorizontal: 6, paddingVertical: 2, borderRadius: radius.full, backgroundColor: colors.surfaceAlt },
  badgeText: { color: colors.textSecondary, fontSize: fontSize.xxs },
  time: { color: colors.textMuted, fontSize: fontSize.xxs, alignSelf: 'flex-end', marginTop: 2 },
});

type MessageListProps = {
  messages: DisplayMessage[];
  /** 会话是否仍在跑：决定最后一个回合是「运行中折叠」还是「完成用时」 */
  running: boolean;
  /** 列表尾部额外内容（目前只有提问卡）；状态行由 `statusText` 单独给，见下面的判定 */
  tail?: React.ReactNode;
  /** 提问卡 id：出现时把列表滚到底，否则用户上翻时看不到这条必须回答的卡 */
  askId?: string;
  /**
   * 运行状态文案 / 图标。**只在没有「正在跑的过程」时渲染**——桌面端这条是二选一：
   * `ChatPanel.tsx:3055` 是 `liveProcess ? <ExecutionProcess .../> : <StatusBar/>`，
   * 有 live process 时状态就由那条过程行自己承担（带转圈、可展开），独立状态栏根本不出现。
   *
   * 手机端此前两边都画：回合行里一条过程摘要 + 底部再一条状态行。底部那条因为倒置列表
   * 锚在 offset 0，看起来永远是「钉在输入卡上方」的那一行——这就是「状态没跟着消息走」。
   */
  statusText?: string;
  statusIcon?: string;
  /**
   * 底部浮层（输入卡 + 状态条）占掉的高度。
   *
   * 消息列表要**铺到屏幕底部、被输入卡压住**，玻璃才有内容可透——这是列表面板做不到的。
   * 倒置列表的 contentContainer 会被整体翻转，所以这里给的是 paddingTop（视觉落在底部），
   * 让最后一条消息能滚到输入卡上方，而不是被永久遮住。
   */
  bottomInset?: number;
  topInset?: number;
  awayFromBottom: boolean;
  onAwayFromBottomChange?: (away: boolean) => void;
  actionsRef?: Ref<ChatScrollActions>;
};

/** 稳定 renderItem / keyExtractor：store 每次事件都产生新数组，内联函数会让 FlatList 对全部行重新求值 */
const keyExtractor = (row: DisplayRow): string => row.key;
const iosAnchor = { minIndexForVisible: 0, autoscrollToTopThreshold: CHAT_AUTO_FOLLOW_THRESHOLD };

/**
 * 消息流 —— inverted FlatList，数据顺序为「最新在前」。
 *
 * 数据不是「一条消息一行」，而是 `buildRows` 产出的**回合行**：一条 assistant 回合一整行，
 * 内部再折叠过程 / 分开结论。理由见 session/turns.ts：
 * 桌面端一条回合可能跨多条 Pi 消息，按消息逐行渲染会得到「每个工具一张卡、每段话说一遍」的长条。
 *
 * inverted 让 offset=0 天然对应最新消息，避免超长、变高消息下 scrollToEnd 使用平均行高
 * 估算而停在历史中间。安卓原生容器会反向换算剩余位移并在同一次手势中交给外层。
 * 没有原生容器时保留原有的手势隔离，避免倒置列表反向跳动。
 * 上翻后显式固定历史消息；Android 贴底时不补偿输入卡的高度变化。
 */
export const MessageList = memo(function MessageList({ messages, running, tail, askId, statusText, statusIcon, bottomInset = 0, topInset = 0, awayFromBottom, onAwayFromBottomChange, actionsRef }: MessageListProps) {
  const styles = useThemedStyles(makeStyles);
  const rows = useMemo(() => buildRows(messages, running, describeProcessItem), [messages, running]);
  // 尾部状态行只在「没有正在跑的过程」时出现：有过程就跟桌面端一样由回合行承担（避免同屏两条状态）
  const liveTurn = rows.find((row) => row.kind === 'turn' && row.turn.active);
  const showStatus = !!statusText && !(liveTurn?.kind === 'turn' && liveTurn.turn.processCount > 0);
  const listRef = useRef<FlatList<DisplayRow>>(null);
  useImperativeHandle(actionsRef, () => ({
    scrollToBottom: () => listRef.current?.scrollToOffset({ offset: 0, animated: true }),
  }), []);
  // 提问卡出现 → 滚到底（倒置列表 offset 0 就是底部），与桌面端 ChatPanel.tsx:1191 同款
  useEffect(() => {
    if (askId) listRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, [askId]);
  const [innerScrollGesture, setInnerScrollGesture] = useState(false);
  const setInnerGesture = useCallback((active: boolean): void => { if (!hasChatScrollChain) setInnerScrollGesture(active); }, []);
  const renderRow = useCallback(({ item }: ListRenderItemInfo<DisplayRow>) => item.kind === 'turn'
    ? <View style={styles.row}><TurnRow turn={item.turn} onInnerScrollGesture={setInnerGesture} /></View>
    : <MessageRow message={item.message} onInnerScrollGesture={setInnerGesture} />, [setInnerGesture]);

  return <BottomPull inverted pullEnabled={!innerScrollGesture}>
    <FlatList
      overScrollMode={listOverScrollMode}
      ref={listRef}
      onScroll={(event) => onAwayFromBottomChange?.(isAwayFromChatBottom(event.nativeEvent.contentOffset.y))}
      scrollEventThrottle={32}
      data={rows}
      // 倒置列表里 header 落在视觉底部，正是桌面端「消息之后、输入卡之前」的位置；
      // 提问卡在上、状态行在下（桌面 ChatPanel.tsx:3050-3057 同序）
      ListHeaderComponent={
        <View style={styles.tail}>
          {tail}
          {showStatus && <MintStatus text={statusText!} icon={statusIcon} />}
        </View>
      }
      renderItem={renderRow}
      keyExtractor={keyExtractor}
      style={styles.wrap}
      contentContainerStyle={[styles.content, { paddingBottom: topInset + space.s2 }, bottomInset > 0 && { paddingTop: bottomInset + 12 }]}
      inverted
      scrollEnabled={!innerScrollGesture}
      maintainVisibleContentPosition={Platform.OS === 'android' ? chatHistoryAnchor(awayFromBottom) : iosAnchor}
      keyboardShouldPersistTaps="handled"
      removeClippedSubviews
      // 首屏与批次的渲染量：长会话下把挂载量压在几十行内，避免一次性挂满几百行造成卡顿
      initialNumToRender={12}
      maxToRenderPerBatch={8}
      windowSize={7}
    />
  </BottomPull>;
});

/**
 * 消息时间（`HH:mm`，24 小时制）——桌面端 `ChatBubbleActions.tsx` 的 `MessageTime` 同款。
 *
 * 时间取不到就不显示：桌面端 `validMessageTimestamp` 同样拒绝把排序兜底值当展示值。
 */
export function MessageTime({ timestamp }: { timestamp?: number }) {
  const styles = useThemedStyles(makeStyles);
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || !Number.isFinite(new Date(timestamp).getTime())) return null;
  const date = new Date(timestamp);
  const text = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
  return <Text style={styles.time}>{text}</Text>;
}

/**
 * 非回合行：系统卡与用户气泡。
 * memo：props 只有该条消息本体，其余消息引用不变 → 浅比较相等 → React 跳过渲染。
 */
const MessageRow = memo(function MessageRow({ message, onInnerScrollGesture }: {
  message: DisplayMessage;
  onInnerScrollGesture: (active: boolean) => void;
}) {
  const styles = useThemedStyles(makeStyles);
  if (message.role === 'system') {
    return <View style={styles.row}><SystemCard message={message} onInnerScrollGesture={onInnerScrollGesture} /></View>;
  }
  return <View style={styles.row}>
    {message.forwardedByMiBo && <View style={styles.forwardLabel}>
      <Forward size={13} color={styles.badgeText.color} />
      <Text style={styles.badgeText}>MiBo 转发</Text>
    </View>}
    <View style={[styles.bubble, styles.userBubble]}>
      {!!message.attachments?.length && <View style={styles.attachments}>{message.attachments.map((attachment) =>
        // 历史附件可能只有 basename（桌面端 log 路径不下发、图片像素也可能已被剥离）：
        // 没有 base64 就退成与 doc 同款的占位卡，别把本机绝对路径露出来、也别喂一个坏 data URI 给 Image。
        attachment.kind === 'image' && attachment.data
          ? <Image key={attachment.id} source={{ uri: `data:${attachment.mimeType ?? 'image/jpeg'};base64,${attachment.data}` }} style={styles.attachmentImage} resizeMode="contain" />
          : <View key={attachment.id} style={styles.attachmentDoc}><Text numberOfLines={2} style={styles.attachmentName}>{attachment.name}</Text></View>)}</View>}
      {!!message.text && <UserText text={message.text} />}
    </View>
    {/* 轻档标记在气泡下方：塞进气泡会与正文混在一起（桌面端 ChatPanel.tsx:3655-3657 同位置） */}
    {(!!message.outOfContext || !!message.imageStripped || !!message.imagesPathOnly) && <View style={styles.badges}>
      {!!message.outOfContext && <View style={styles.badge}><Text style={styles.badgeText}>已退出上下文</Text></View>}
      {!!message.imageStripped && !message.outOfContext && <View style={styles.badge}><Text style={styles.badgeText}>历史图片已整理</Text></View>}
      {!!message.imagesPathOnly && <View style={styles.badge}><Text style={styles.badgeText}>图片仅传路径</Text></View>}
    </View>}
    <MessageTime timestamp={message.createdAt} />
  </View>;
});
