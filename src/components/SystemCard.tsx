import { useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import type { DisplayMessage } from '../session/messages';
import { SYSTEM_LABELS } from '../session/tools';
import { ALWAYS_EXPANDED_KINDS, authLinkFromRow, RESULT_KINDS, RESULT_ROW_RE, statusTone } from '../session/system-status';
import type { ThemeColors } from '../theme/tokens';
import { fontSize, radius, space } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { ChevronIcon, SystemKindIcon, iconSize } from './icons';
import { MarkdownView } from './markdown/MarkdownView';

const monoFont = Platform.select({ ios: 'Menlo', android: 'monospace' });

/** 正文行高（PC 的 `leading-[1.55]` + `--text-body`） */
const BODY_LINE_HEIGHT = fontSize.body * 1.55;
/** 结果卡展开限高：PC 的 `calc(6lh + 0.5px)` —— 约 6 行，超出内部滚动 */
const RESULT_BODY_MAX_HEIGHT = BODY_LINE_HEIGHT * 6 + 0.5;
/** 摘要卡展开限高：PC 的 `calc(16lh + 0.5px)` */
const SUMMARY_BODY_MAX_HEIGHT = 22 * 16 + 0.5;
/** 日志路径行：PC 渲染成可点链接（在文件夹中显示）；手机上无此能力，降级为等宽可复制文本 */
const LOG_PATH_RE = /^完整输出:\s*(\S.*)$/;

type SystemCardProps = {
  message: DisplayMessage;
  /** 内层滚动期间锁住外层 inverted 列表（与思考块/工具卡同款） */
  onInnerScrollGesture: (active: boolean) => void;
};

/**
 * 系统消息卡：kind 图标 + 标签 + 状态行（状态从正文首个状态行解析），展开看正文。
 *
 * 正文按 kind 分三种（与 PC ChatPanel 同口径）：
 *  - 结果型（delegation / shell / human-action）：逐行渲染——⏺ 行拆成 名称/状态/时长 分别着色、首条 ⏺ 行不重复
 *    （已上标题栏）、`完整输出:` 行走等宽、限高 6 行滚动；
 *  - 摘要（summary）：正文是 markdown，走 MarkdownView，限高 16 行；
 *  - 其余：纯文本原文。
 * 所有系统 kind 默认折叠（PC `ChatPanel.tsx:3378-3380`）；手机自有的 error/system 是即时提示，保持展开。
 */
export function SystemCard({ message, onInnerScrollGesture }: SystemCardProps) {
  const [expanded, setExpanded] = useState(false);
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const kind = message.systemKind ?? 'system';
  const body = (message.text ?? '').replace(/^\[系统消息\](-\[[^\]]*\])?\s*/, '');
  const lines = body.split('\n');
  const firstDotIndex = lines.findIndex((line) => line.startsWith('⏺ '));
  const status = firstDotIndex >= 0 ? lines[firstDotIndex]?.match(RESULT_ROW_RE) : null;
  const isResult = RESULT_KINDS.has(kind);
  const isSummary = kind === 'summary';
  const collapsible = !ALWAYS_EXPANDED_KINDS.has(kind);
  const showBody = (!collapsible || expanded) && !!body;
  // 与桌面端 ChatPanel.tsx:3373-3376 的三档同源：失败 = --color-fail（#ff5f57），
  // 中止系/等待操作 = --color-interrupt，完成 = --color-done。**失败不是 danger**：
  // danger 是运行错误卡的底色语义，两者在桌面端是两个 token。
  const toneColors = { failed: colors.fail, interrupt: colors.interrupt, done: colors.done };
  const statusColor = (value: string | undefined): string => toneColors[statusTone(value)];
  // 运行错误卡的视觉档位：桌面端 ERROR_TONE_STYLE（ChatPanel.tsx:121-124）——
  // warn（限流/超时/繁忙，可自愈）→ --color-warning，error（需用户处理）→ --color-danger。
  // 只影响**图标**：卡片不描边、底色用中性底、正文保持正文色（2026-10-29 用户定的口径），
  // 整卡转红反而让「可自愈」与「必须处理」看起来一样重。
  const isError = kind === 'error';
  const errorColor = (message.systemTone ?? 'error') === 'warn' ? colors.warning : colors.danger;

  return <View style={styles.systemCard}>
    <Pressable disabled={!collapsible} style={styles.systemHeader} onPress={() => setExpanded((value) => !value)}>
      <SystemKindIcon kind={kind} color={isError ? errorColor : undefined} />
      {/* 标题栏与桌面端 ChatPanel.tsx:3414-3424 同序：kind 图标 → ⏺（着状态色）→ 标签 →「- 状态 · Ns」 */}
      {!!status && <View accessible={false} style={[styles.statusDot, { backgroundColor: statusColor(status[2]) }]} />}
      <Text style={styles.systemLabel}>{SYSTEM_LABELS[kind] ?? '系统消息'}</Text>
      {!!status && <Text style={styles.systemStatus}>
        {'- '}<Text style={{ color: statusColor(status[2]) }}>{status[2]}</Text>{status[3] ? ` · ${status[3]}s` : ''}
      </Text>}
      {collapsible && <View style={styles.systemChevron}><ChevronIcon size={iconSize.nav} direction={expanded ? 'down' : 'right'} /></View>}
    </Pressable>
    {showBody && (isResult
      ? <ScrollView
        style={styles.resultScroll}
        contentContainerStyle={styles.resultBody}
        nestedScrollEnabled={false}
        onTouchStart={() => onInnerScrollGesture(true)}
        onTouchEnd={() => onInnerScrollGesture(false)}
        onScrollEndDrag={() => onInnerScrollGesture(false)}
        onMomentumScrollEnd={() => onInnerScrollGesture(false)}
        onResponderRelease={() => onInnerScrollGesture(false)}
        onResponderTerminate={() => onInnerScrollGesture(false)}
      >
        {lines.map((row, index) => {
          // 首条 ⏺ 行的状态/时长已上标题栏，正文里跳过避免重复（PC 同款）
          if (index === firstDotIndex) return null;
          const logPath = LOG_PATH_RE.exec(row);
          if (logPath) return <Text key={index} selectable style={styles.logPath}>{logPath[1]}</Text>;
          // 「等待你操作」卡里的授权链接：桌面端是可点蓝链，手机端也必须能点开，
          // 否则这张卡只告诉用户「等人操作」却不给出可操作的入口。
          const authLink = authLinkFromRow(row);
          if (authLink) return <Pressable key={index} onPress={() => {
            // 与 markdown/inline.tsx 的 openLink 同一约定：打不开不静默吞掉，记日志后由用户自行处理。
            Linking.openURL(authLink.url).catch((error: unknown) => {
              console.error('[system-card] 打开授权链接失败', authLink.url, error);
            });
          }}><Text style={styles.authLink}>{authLink.label}: {authLink.url}</Text></Pressable>;
          const parsed = row.startsWith('⏺ ') ? row.match(RESULT_ROW_RE) : null;
          if (!parsed) return row.trim() === '' ? null : <Text key={index} selectable style={styles.bodyLine}>{row.replace(/^⏺(?=\s)/, '●')}</Text>;
          const color = statusColor(parsed[2]);
          return <Text key={index} selectable style={styles.bodyLine}>
            <Text style={[styles.inlineDot, { color }]}>● </Text>
            <Text style={styles.resultName}>{parsed[1]}</Text>
            <Text style={styles.resultStatus}> - <Text style={{ color }}>{parsed[2]}</Text></Text>
            {parsed[3] ? <Text style={styles.resultDuration}> • {parsed[3]}s</Text> : null}
          </Text>;
        })}
      </ScrollView>
      : isSummary
        ? <ScrollView
          style={styles.summaryScroll}
          contentContainerStyle={styles.summaryBody}
          nestedScrollEnabled={false}
          onTouchStart={() => onInnerScrollGesture(true)}
          onTouchEnd={() => onInnerScrollGesture(false)}
          onScrollEndDrag={() => onInnerScrollGesture(false)}
          onMomentumScrollEnd={() => onInnerScrollGesture(false)}
          onResponderRelease={() => onInnerScrollGesture(false)}
          onResponderTerminate={() => onInnerScrollGesture(false)}
        >
          <MarkdownView text={body} />
        </ScrollView>
        : <>
          <Text selectable style={styles.systemBody}>{body}</Text>
          {/* 建议行（桌面端 FlowErrorCard 的 hint）：与正文同宽、弱一档，纯文案不带按钮 */}
          {!!message.systemHint && <Text selectable style={styles.systemHint}>{message.systemHint}</Text>}
        </>)}
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  // 左侧系统卡片，与 assistant 气泡左对齐（PC 是 padding 32 + 头像占位 40 后对齐内容列；手机无头像列，
  // 所以不能缩进——早先的 marginLeft 54 会把卡片从左侧推开，展开后更是一路撑到右侧，看着像跑到用户侧了）
  systemCard: { maxWidth: '82%', alignSelf: 'flex-start', borderRadius: radius.lg, borderBottomLeftRadius: 4, backgroundColor: colors.chatPanel, overflow: 'hidden' },
  systemHeader: { minHeight: 36, paddingHorizontal: space.s3, flexDirection: 'row', alignItems: 'center', gap: 6 },
  systemLabel: { color: colors.systemLabel, fontSize: fontSize.caption, fontWeight: '600' },
  // Avoid U+23FA: Android/iOS can render it as a colored emoji button, ignoring text color.
  statusDot: { width: 6, height: 6, borderRadius: radius.full, marginHorizontal: 1 },
  inlineDot: { fontSize: fontSize.xxs },
  systemStatus: { color: colors.textPrimary, fontSize: fontSize.caption, fontWeight: '600' },
  systemChevron: { marginLeft: 'auto' },
  summaryScroll: { flexGrow: 0, flexShrink: 0, maxHeight: SUMMARY_BODY_MAX_HEIGHT },
  summaryBody: { paddingHorizontal: space.s3, paddingBottom: 10 },
  systemBody: { paddingHorizontal: space.s3, paddingBottom: 10, color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 20 },
  systemHint: { paddingHorizontal: space.s3, paddingBottom: 10, color: colors.textMuted, fontSize: fontSize.sm, lineHeight: 20 },
  // 结果卡正文：与标题栏对齐的内边距，行间不加间隙（PC 用 py-0.5 的行内边距模拟）
  resultScroll: { flexGrow: 0, flexShrink: 0, maxHeight: RESULT_BODY_MAX_HEIGHT },
  resultBody: { paddingHorizontal: space.s3, paddingBottom: 8 },
  bodyLine: { color: colors.textSecondary, fontSize: fontSize.body, lineHeight: BODY_LINE_HEIGHT, paddingVertical: 2 },
  resultName: { color: colors.textPrimary },
  resultStatus: { color: colors.textPrimary, fontSize: fontSize.caption, fontWeight: '600' },
  resultDuration: { color: colors.textMuted, fontSize: fontSize.caption },
  // 日志路径行：手机不能「在文件夹中显示」，降级为等宽可复制文本（与 PC 的信息量一致：完整日志在电脑上）
  logPath: { color: colors.info, fontFamily: monoFont, fontSize: fontSize.caption, paddingVertical: 2 },
  authLink: { color: colors.info, fontSize: fontSize.body, lineHeight: BODY_LINE_HEIGHT, paddingVertical: 2, textDecorationLine: 'underline' },
});
