import { GeneratedImages } from './GeneratedImages';
import { memo, useEffect, useState } from 'react';
import { Image, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { formatUsage } from '../session/messages';
import { describeProcessItem } from '../session/tools';
import type { ProcessItem, TurnPiece, TurnView as TurnViewData } from '../session/turns';
import { formatTurnDuration, summarizeProcess, turnMode } from '../session/turns';
import type { ThemeColors } from '../theme/tokens';
import { fontSize, radius, space } from '../theme/tokens';
import { useThemedStyles } from '../theme/theme-context';
import { ChevronIcon, SpinIcon, ToolIcon, iconSize } from './icons';
import { MarkdownView } from './markdown/MarkdownView';
import { ToolCard } from './ToolCard';

const monoFont = Platform.select({ ios: 'Menlo', android: 'monospace' });

/** 过程展开区高度上限：与思考块同档（6 行 13px + 内边距） */
const DETAIL_MAX_HEIGHT = fontSize.detail * 9.75 + 24;
/** 已完成回合的展开视口：桌面端 `.execution-process-viewport { max-height: 240px; overflow-y: auto }` */
const TRANSCRIPT_MAX_HEIGHT = 240;

type TurnRowProps = {
  turn: TurnViewData;
  onInnerScrollGesture: (active: boolean) => void;
};

/**
 * 一次「执行」的渲染 —— 对应桌面端 `ExecutionProcess`（运行中折一行）+ `CompletedExecution`（完成后折「用时 X」）
 * 与 preserveSegments（保留片段）三种形态。**三种形态由两个独立事实决定，不能压成一个标志位**
 * （压过一版就踩了坑：运行中若模型先跑工具、还没吐正文，既没有正文片段可摊、又因为 `active` 被 header
 * 挡掉，整行只剩一个计时器，工具卡和状态行全不显示）：
 *
 *  - `running`：过程折成一行摘要（带转圈），正文照常流式；模型只跑工具时也至少有这一行在动
 *  - `folded`：已完成且抽出了结论 → 一行「用时 X ⌄」，展开进**有界视口**按原顺序回放过程
 *  - `flat`：抽不出结论（被打断 / 只有中间叙述）→ 正文直接显示、过程按原顺序折叠（PC 的 preserveSegments）
 */
export const TurnRow = memo(function TurnRow({ turn, onInnerScrollGesture }: TurnRowProps) {
  const styles = useThemedStyles(makeStyles);
  const [open, setOpen] = useState(false);
  // 折成一行「用时 X」的前提是抽出了结论、且确实有过程可回放；其余（运行中 / 被打断 / 只跑了工具）
  // 分别走 running 与 flat。判定在 session/turns.ts 的 turnMode 里，纯函数、有测试守着。
  const mode = turnMode(turn);
  const foldable = mode === 'folded';
  // 已完成一律给时间行；保留片段态（preserveSegments）桌面端用的是 running 那套措辞（「已执行 …」）
  const timeLabel = formatTurnDuration(turn.durationMs,
    mode === 'flat' ? { active: true, interrupted: turn.interrupted } : { interrupted: turn.interrupted });
  // Both entry paths must render the same pieces; the completed transcript
  // already provides the bounded scroll viewport for its child summaries.
  const pieces = () => turn.pieces.map((piece) => piece.kind === 'process'
    ? <ProcessSummary key={piece.key} piece={piece} turn={turn} inTranscript={foldable} onInnerScrollGesture={onInnerScrollGesture} />
    : <View key={piece.key} style={styles.agentBlock}>
      <MarkdownView text={piece.text} fadeTail={piece.tail} />
    </View>);

  return <View style={styles.row}>
    {mode === 'running' && turn.startedAt !== undefined && <TurnTimer startedAt={turn.startedAt} />}

    {mode !== 'running' && (foldable
      ? <Pressable style={styles.header} accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={() => setOpen((value) => !value)}>
        <Text style={styles.headerLabel}>{timeLabel}</Text>
        <ChevronIcon direction={open ? 'down' : 'right'} />
      </Pressable>
      : <View style={styles.header}><Text style={styles.headerLabel}>{timeLabel}</Text></View>)}

    {/* 已完成：展开才回放，且整段过程装在一个有界视口里（桌面端 240px，超出内部滚动） */}
    {mode === 'folded' && open && <ScrollView
      style={styles.transcriptScroll}
      // 父列表已在本手势内关闭；这里也禁用 nested dispatch，边界剩余位移不上交（同思考块）
      nestedScrollEnabled={false}
      onTouchStart={() => onInnerScrollGesture(true)}
      onTouchEnd={() => onInnerScrollGesture(false)}
      onScrollEndDrag={() => onInnerScrollGesture(false)}
      onMomentumScrollEnd={() => onInnerScrollGesture(false)}
      onResponderRelease={() => onInnerScrollGesture(false)}
      onResponderTerminate={() => onInnerScrollGesture(false)}
    >
      <View style={styles.transcript}>
        {pieces()}
      </View>
    </ScrollView>}

    {!foldable && pieces()}

    <GeneratedImages turn={turn} />
    {turn.conclusion.length > 0 && <View style={styles.conclusion}>
      {turn.conclusion.map((item) => <View key={item.key} style={styles.agentBlock}>
        <MarkdownView text={item.text} />
      </View>)}
    </View>}

    {!!turn.usage && <Text style={styles.meta}>{formatUsage(turn.usage)}</Text>}
  </View>;
});

/** 运行或结束后的过程摘要行：一个过程切片，默认折成一行 */
function ProcessSummary({ piece, turn, inTranscript, onInnerScrollGesture }: {
  piece: Extract<TurnPiece, { kind: 'process' }>;
  turn: TurnViewData;
  inTranscript: boolean;
  onInnerScrollGesture: (active: boolean) => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const [open, setOpen] = useState(false);
  const [openRecords, setOpenRecords] = useState<ReadonlySet<string>>(() => new Set());
  const singleKey = piece.items.length === 1 ? piece.items[0].key : undefined;
  const summary = summarizeProcess(piece.items, describeProcessItem) || turn.summary;
  const toggleRecord = (key: string) => setOpenRecords((previous) => {
    const next = new Set(previous);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    return next;
  });
  const toggleSummary = () => {
    if (!open && singleKey && !openRecords.has(singleKey)) toggleRecord(singleKey);
    setOpen((value) => !value);
  };
  const details = () => singleKey
    ? renderItems(piece.items, styles, onInnerScrollGesture, turn.active)
    : piece.items.map((item) => {
      // ToolCard already owns its disclosure. Like desktop ProcessRecordView,
      // image and thinking records under a multi-record segment open separately.
      if (item.kind !== 'images' && item.kind !== 'thinking') {
        return renderItems([item], styles, onInnerScrollGesture, turn.active);
      }
      const expanded = openRecords.has(item.key);
      return <View key={item.key} style={styles.processRecord}>
        <Pressable style={styles.processHeader} accessibilityRole="button" accessibilityState={{ expanded }}
          onPress={() => toggleRecord(item.key)}>
          <ToolIcon name={item.kind === 'images' ? 'describe_image' : 'read'} />
          <Text numberOfLines={1} style={styles.processLabel}>{summarizeProcess([item], describeProcessItem)}</Text>
          <ChevronIcon direction={expanded ? 'down' : 'right'} />
        </Pressable>
        {expanded && <View style={styles.recordDetail}>{renderItems([item], styles, onInnerScrollGesture, turn.active)}</View>}
      </View>;
    });
  return <View style={styles.process}>
    <Pressable style={styles.processHeader} accessibilityRole="button" accessibilityState={{ expanded: open }} onPress={toggleSummary}>
      <ToolIcon name={iconOf(piece.items, turn)} />
      <Text numberOfLines={1} style={styles.processLabel}>{summary}</Text>
      {piece.running && <SpinIcon size={iconSize.card} />}
      <ChevronIcon direction={open ? 'down' : 'right'} />
    </Pressable>
    {open && (inTranscript ? <View style={styles.detail}>{details()}</View> : <View style={styles.detail}>
      <ScrollView
        style={turn.active ? styles.detailScroll : styles.transcriptScroll}
        nestedScrollEnabled={false}
        onTouchStart={() => onInnerScrollGesture(true)}
        onTouchEnd={() => onInnerScrollGesture(false)}
        onScrollEndDrag={() => onInnerScrollGesture(false)}
        onMomentumScrollEnd={() => onInnerScrollGesture(false)}
        onResponderRelease={() => onInnerScrollGesture(false)}
        onResponderTerminate={() => onInnerScrollGesture(false)}
      >
        {details()}
      </ScrollView>
    </View>)}
  </View>;
}

function iconOf(items: ProcessItem[], turn: TurnViewData): string {
  const tool = items.find((item) => item.kind === 'tool' || item.kind === 'images');
  if (tool?.kind === 'images') return 'describe_image';
  if (tool?.kind === 'tool') return tool.tool.name;
  return items.some((item) => item.kind === 'thinking') ? 'read' : turn.iconName;
}

/** 思考/中间叙述流式期间只渲染尾部窗口（字符）：整段几万字每帧重排会追不上帧率 */
const STREAM_WINDOW_CHARS = 1500;

/**
 * 过程条目渲染。与桌面端 `ProcessDetails`（ExecutionProcess.tsx:127-150）同分工：
 *  - 全是思考 → 等宽 `<pre>`（手机端等价物）
 *  - 混有正文 → 正文按 markdown 渲染（桌面端走 AssistantContent）
 * 工具一律交给 ToolCard（自带按工具分叉的形态）。
 */
function renderItems(items: ProcessItem[], styles: ReturnType<typeof makeStyles>, onInnerScrollGesture: (active: boolean) => void, live: boolean) {
  return items.map((item) => {
    if (item.kind === 'images') {
      return <View key={item.key} style={styles.imageGroup}>
        {!!item.previews.images.length && <View style={styles.imageRow}>
          {item.previews.images.map((image) => <Image key={image.id} accessibilityLabel={image.name} style={styles.imagePreview}
            source={{uri:`data:${image.mimeType ?? 'image/jpeg'};base64,${image.data}`}} resizeMode="contain" />)}
        </View>}
      </View>;
    }
    if (item.kind === 'tool') {
      return <ToolCard key={item.key} tool={item.tool} onInnerScrollGesture={onInnerScrollGesture} live={live} />;
    }
    if (item.kind === 'commentary') {
      return <View key={item.key} style={styles.commentary}><MarkdownView text={item.text} /></View>;
    }
    // 此处只负责渲染已展开的思考正文；折叠状态由 ProcessSummary 统一管理。
    return <Text key={item.key} selectable style={styles.thinkingText}>{live && item.text.length > STREAM_WINDOW_CHARS
      ? `…${item.text.slice(-STREAM_WINDOW_CHARS)}` : item.text}</Text>;
  });
}

/** 实时走秒：桌面端 ExecutionTimer 同款，本地一秒一跳，不让整条消息跟着重渲染 */
function TurnTimer({ startedAt }: { startedAt: number }) {
  const styles = useThemedStyles(makeStyles);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);
  return <Text style={styles.timer}>{formatTurnDuration(Math.max(0, now - startedAt), { active: true })}</Text>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  // ⚠ 行必须显式 flexGrow: 0 / flexShrink: 0：inverted 列表里按内容定高的行不能参与弹性分配。
  // 这里**不加** paddingBottom——行间距由 MessageList 的行容器统一给，两处都加会变成其它行的两倍。
  row: { flexGrow: 0, flexShrink: 0 },
  timer: { color: colors.textMuted, fontSize: fontSize.caption, fontWeight: '500', marginBottom: 4 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 4, alignSelf: 'flex-start', maxWidth: '100%' },
  headerLabel: { color: colors.textMuted, fontSize: fontSize.caption },
  // 展开后的过程回放：左侧竖线 + 深一档底，与桌面端 execution-transcript 的层级一致
  transcriptScroll: { flexGrow: 0, flexShrink: 0, maxHeight: TRANSCRIPT_MAX_HEIGHT },
  transcript: { borderLeftWidth: 2, borderLeftColor: colors.border, paddingLeft: space.s2, marginTop: 2 },
  commentary: { marginBottom: space.s2 },
  process: { marginBottom: 4 },
  processRecord: { marginBottom: 2 },
  recordDetail: { paddingLeft: space.s2 },
  imageGroup: { marginBottom: 5 },
  imageRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 5 },
  imagePreview: { width: 76, height: 76, borderRadius: radius.lg, backgroundColor: colors.surfaceAlt },
  // maxWidth 必须给：alignSelf: 'flex-start' 的容器按内容定宽，命令摘要很长时拿不到可用宽度，
  // 单行截断就退化成溢出（文字被画到容器外面）而不是省略号
  processHeader: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 3, alignSelf: 'flex-start', maxWidth: '100%' },
  processLabel: { flexShrink: 1, color: colors.toolTitle, fontSize: fontSize.caption, fontWeight: '600' },
  detail: { marginTop: 2, borderRadius: radius.lg, backgroundColor: colors.chatPanel, paddingHorizontal: 8, paddingVertical: 6 },
  detailScroll: { flexGrow: 0, flexShrink: 0, maxHeight: DETAIL_MAX_HEIGHT },
  thinkingText: { color: colors.textSecondary, fontFamily: monoFont, fontSize: fontSize.detail, lineHeight: fontSize.detail * 1.625, marginBottom: 4 },
  bubble: { flexGrow: 0, flexShrink: 0, maxWidth: '88%', padding: 13, borderRadius: radius.lg, marginBottom: space.s2 },
  // Mint 正文不套气泡（桌面端 msg-conclusion 同样是透明无底），靠一条横线与上文分开
  agentBlock: { alignSelf: 'stretch', marginBottom: space.s2 },
  conclusion: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.divider, paddingTop: 12, marginTop: 4 },
  meta: { color: colors.textMuted, fontSize: fontSize.caption, marginTop: 2, marginBottom: 4 },
});
