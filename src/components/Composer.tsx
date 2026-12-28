import { useComposerFocus } from '../hooks/useComposerFocus';
import { composerGap } from '../theme/layout';
import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { AppState, Image, Pressable, ScrollView, StyleSheet, View, type ViewInstance } from 'react-native';
import { Text, TextInput } from './Typography';
import Svg, { Circle } from 'react-native-svg';
import { Gauge, Paperclip, PencilSparkles } from 'lucide-react-native';
import type { ModelCapabilities, PermissionMode } from '../protocol/types';
import type { AttachmentKind, DraftAttachment } from '../session/attachments';
import { THINKING_LABELS } from '../session/thinking';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, dictationRecording, fontSize, radius, space } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import type { ComposerControl } from '../types';
import { Glass } from './Glass';
import { ProjectAccountUsage } from './ProjectAccountUsage';
import type { MobileAccountUsage } from '../session/account-usage';
import { AttachmentKindIcon, ChevronIcon, ComposerIcon, DictationStopIcon, Icon, MicIcon, SendIcon, SpinIcon, iconSize } from './icons';
import { DictationWave } from './DictationWave';
import { useTransientNotice } from './useTransientNotice';
import { loadVoiceKey } from '../security/voice-key-store';
import { dictationComposer } from '../voice/dictation-send';
import { useDictationSelection } from '../voice/use-dictation-selection';
import { cancelRecording, discardRecording, startRecording, stopRecording, transcribeRecording, type VoicePhase } from '../voice/voice-input';

export type ModelProvider = ModelCapabilities['providers'][number];

export type ComposerProps = {
  draft: string;
  /** Android 模糊目标（消息区）；由 ChatScreen 传入，不参与业务 */
  blurTarget?: RefObject<ViewInstance | null>;
  running: boolean;
  /** 上下文整理中：桌面端此时蒙住输入卡片并禁用输入/发送（ChatInput.tsx:421-441） */
  compacting: boolean;
  /** 是否已绑定会话（决定发送键是「发送」还是「中止」） */
  hasSession: boolean;
  permission: PermissionMode;
  permissionLabel: string;
  thinking: string;
  thinkingOptions: string[];
  model: string;
  provider: ModelProvider | null;
  contextPercent: number | null;
  /** 上下文窗口大小（token）；未知时悬浮只报百分比 */
  contextWindow: number | null;
  control: ComposerControl;
  attachments: DraftAttachment[];
  onDraftChange: (value: string) => void;
  onControlChange: (control: ComposerControl) => void;
  dictationOwner: string;
  readAccountUsage?: () => Promise<MobileAccountUsage>;
  optimizePrompt?: (draft: string, signal: AbortSignal) => Promise<string>;
  accountUsageScope: string;
  onSend: (text?: string) => void;
  onStop: () => void;
  onSelectModel: (modelId: string, level?: string) => Promise<void>;
  onSelectPermission: (mode: PermissionMode) => void;
  onPickAttachments: (kind: AttachmentKind) => void;
  onRemoveAttachment: (id: string) => void;
};

const PERMISSION_OPTIONS = [['readonly', '只读'], ['standard', '标准'], ['full', '完全访问']] as const;

/** 附件菜单两项，顺序即上下排布：图片在上、文档在下（与 PC 附件菜单同序） */
const ATTACHMENT_OPTIONS = [['image', '图片'], ['doc', '文档']] as const;

// ── 上下文使用率环（几何与 PC 的 .ctx-ring 一致）────────────────
/** PC：svg 20×20 / r=8 / stroke 2.5 / 从 12 点起画（svg 整体旋转 -90°） */
const RING_SIZE = 20;
const RING_R = 8;
const RING_STROKE = 2.5;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_R; // 50.27

/** 与 PC 的 ctxTip 同口径 */
function contextTip(percent: number | null, windowTokens: number | null): string {
  if (windowTokens === null) return percent === null ? '上下文用量暂未上报' : `上下文使用率 ${Math.round(percent)}%`;
  const windowLabel = formatTokenWindow(windowTokens);
  return percent === null ? `上下文窗口 ${windowLabel} · 用量暂未上报` : `上下文窗口 ${windowLabel} · 已用 ${Math.round(percent)}%`;
}

/** 与 PC 的 formatTokenWindow 同口径（十进制优先：128000 同时是 125×1024，先判 1024 会显示成 125K） */
function formatTokenWindow(tokens: number): string {
  if (tokens >= 1_000_000) return `${Number((tokens / 1_000_000).toFixed(2))}M`;
  if (tokens % 1000 === 0) return `${tokens / 1000}K`;
  if (tokens % 1024 === 0) return `${tokens / 1024}K`;
  return `${Math.floor(tokens / 1000)}K`;
}

/**
 * 输入卡片：多行输入 + 工具栏（模型/权限/思考/上下文占用/发送）+ 工具菜单。
 * memo：流式期间 App 每帧重渲染，props 未变时跳过整块输入卡（调用方需传稳定 props，见 App 的 composer）。
 */
export const Composer = memo(function Composer(props: ComposerProps) {
  const { colors, shadow, effectiveMode } = useTheme();
  const inputRef = useComposerFocus();
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  const { draft, running, compacting, hasSession, permission, permissionLabel, thinking, thinkingOptions, model, provider, contextPercent, contextWindow, control, attachments } = props;
  const [showContextTip, setShowContextTip] = useState(false);
  const [thinkingModel, setThinkingModel] = useState<string>();
  const [selecting, setSelecting] = useState(false);
  const selection = useRef(false);
  const activeModel = model || provider?.currentModel;
  const models = provider?.models ?? [];
  const activeModelName = models.find((item) => item.id === activeModel)?.name ?? activeModel ?? '模型';
  const levelsFor = (item: ModelProvider['models'][number]) =>
    item.thinkingLevels ?? (item.id === activeModel ? thinkingOptions : []);
  const expandedModel = models.find((item) => item.id === thinkingModel);
  const modelMenuOpen = control === 'model';
  useEffect(() => {
    if (!modelMenuOpen) setThinkingModel(undefined);
  }, [modelMenuOpen]);
  const selectModel = async (modelId: string, level?: string) => {
    if (selection.current) return;
    selection.current = true;
    setSelecting(true);
    try { await props.onSelectModel(modelId, level); }
    finally { selection.current = false; setSelecting(false); }
    props.onControlChange(null);
  };

  const [voice, setVoice] = useState<VoicePhase>('idle');
  const [voiceNotice, setVoiceNotice] = useTransientNotice();
  const latest = useRef(props);
  latest.current = props;
  const [optimizing, setOptimizing] = useState(false);
  const pendingPrompt = useRef<AbortController | undefined>(undefined);
  useLayoutEffect(() => () => pendingPrompt.current?.abort(), [draft, props.dictationOwner, props.optimizePrompt, compacting]);
  async function optimizeDraft() {
    const optimize = props.optimizePrompt;
    if (!optimize || !draft.trim() || compacting || pendingPrompt.current) return;
    const controller = new AbortController();
    pendingPrompt.current = controller;
    setOptimizing(true);
    props.onControlChange(null);
    try {
      const text = await optimize(draft, controller.signal);
      const current = latest.current;
      if (!controller.signal.aborted && text && current.draft === draft &&
          current.dictationOwner === props.dictationOwner && current.optimizePrompt === optimize && !current.compacting)
        current.onDraftChange(text);
    } catch {
      if (!controller.signal.aborted) setVoiceNotice('提示词优化失败，原文已保留');
    } finally {
      pendingPrompt.current = undefined;
      setOptimizing(false);
    }
  }
  const voiceSelection = useDictationSelection(props.dictationOwner);
  const [dictation] = useState(() => dictationComposer({
    owner: () => latest.current.dictationOwner,
    begin: () => voiceSelection.begin(latest.current.draft),
    start: async () => {
      if (!(await loadVoiceKey())) throw new Error('请先在设置里配置语音识别密钥');
      await startRecording();
    },
    stop: stopRecording, cancel: cancelRecording, transcribe: transcribeRecording, discard: discardRecording,
    error: (reason) => setVoiceNotice(reason.replace(/。$/u, '')),
    phase: setVoice,
    append: (text) => {
      const { draft: current, onDraftChange } = latest.current;
      const merged = voiceSelection.insert(current, text);
      onDraftChange(merged);
      return merged;
    },
    send: (merged) => latest.current.onSend(merged),
  }));
  useEffect(() => {
    if (compacting) dictation.cancel();
    const sub = AppState.addEventListener('change', (state) => { if (state !== 'active') dictation.cancel(); });
    return () => { sub.remove(); dictation.cancel(); };
  }, [dictation, props.dictationOwner, compacting]);
  const contextTipText = contextTip(contextPercent, contextWindow);
  /** 有内容可发（正文或附件） */
  const hasContent = !!draft.trim() || attachments.length > 0;
  /**
   * 与 PC ChatInput 同口径：**busy 时有输入就是发送**（走 steer 插话打断），
   * 只有「忙碌且输入为空」才让位给打断键。早先手机端 busy 时无论有没有输入都显示打断，
   * 导致想插话只能先停掉任务。
   */
  // 压缩期间与桌面端 inputDisabled 同款：既不显示打断键，也不允许发送
  const showStop = !compacting && running && hasSession && !hasContent && voice === 'idle';
  const sendDisabled = compacting || selecting || (!showStop && !hasContent && voice === 'idle');
  return <View style={styles.composerCard}>
    {/* 与首页/会话列表的悬浮按钮共用液态材质：消息在卡片背后滚动，折射与模糊都真实发生在这块表面上 */}
    <Glass variant="liquid" blur composerOptics composerCastShade radius={24} intensity={8} sheen={false} blurTarget={props.blurTarget} elevated={false} fill={colors.liquidClearFill} style={styles.composerGlass} />
    {!!attachments.length && <View style={styles.attachmentPreview}>{attachments.map((attachment) => <View key={attachment.id} style={styles.attachmentItem}>
      {attachment.kind === 'image'
        ? <Image source={{ uri: `data:${attachment.mimeType};base64,${attachment.data}` }} style={styles.attachmentImage} resizeMode="contain" />
        : <Text numberOfLines={2} style={styles.attachmentName}>{attachment.name}</Text>}
      <Pressable accessibilityLabel={`移除 ${attachment.name}`} onPress={() => props.onRemoveAttachment(attachment.id)} style={styles.attachmentRemove}>
        <Icon name="cross" size={10} color={colors.textSecondary} />
      </Pressable>
    </View>)}</View>}
    {/* 占位色必须显式给：Android 主题是 DayNight，系统深色下原生 hint 色接近白，白底卡片上会看不见 */}
    {/* 占位文案与桌面端同序：压缩中 > 运行中 > 空闲（ChatInput.tsx:438） */}
    <TextInput ref={inputRef} value={draft} onChangeText={props.onDraftChange} editable={!compacting}
      selection={voiceSelection.selection} onSelectionChange={voiceSelection.onSelectionChange}
      placeholder={compacting ? '正在整理上下文，请稍候' : running ? '输入以引导当前任务…' : '给 EasyMint 发送消息…'}
      placeholderTextColor={colors.textMuted} keyboardAppearance={effectiveMode} multiline style={styles.composerInput} />
    <View style={styles.composerToolbar}>
      {voice !== 'recording' && <>
      {/* 附件、权限与模型共用一个菜单槽位，避免展开互相遮挡。 */}
      <Pressable accessibilityLabel="添加附件" accessibilityState={{ expanded: control === 'attachment' }}
        style={[styles.composerIconButton, control === 'attachment' && styles.composerControlActive]}
        onPress={() => props.onControlChange(control === 'attachment' ? null : 'attachment')}>
        <Paperclip size={16} color={control === 'attachment' ? colors.textPrimary : colors.textMuted} strokeWidth={1.8} />
      </Pressable>
      <Pressable accessibilityLabel={`选择权限，当前 ${permissionLabel}`} style={[styles.composerIconButton, control === 'permission' && styles.composerControlActive]} onPress={() => props.onControlChange(control === 'permission' ? null : 'permission')}>
        <ComposerIcon kind="permission" permission={permission} active={control === 'permission'} />
      </Pressable>
      <View style={styles.toolbarSpacer} />
      {!!props.optimizePrompt && <Pressable accessibilityRole="button" accessibilityLabel={optimizing ? '正在优化提示词' : '优化提示词'}
        accessibilityState={{ busy: optimizing, disabled: optimizing || compacting || !draft.trim() }}
        disabled={optimizing || compacting || !draft.trim()}
        style={[styles.composerIconButton, (!draft.trim() || compacting) && commonStyles.dim]}
        onPress={() => void optimizeDraft()}>
        {optimizing ? <SpinIcon size={16} color={colors.textPrimary} />
          : <PencilSparkles size={16} color={colors.textSecondary} />}
      </Pressable>}
      {!!props.readAccountUsage && <Pressable accessibilityRole="button" accessibilityLabel="余额与额度"
        accessibilityState={{ expanded: control === 'usage' }}
        style={[styles.composerIconButton, control === 'usage' && styles.composerControlActive]}
        onPress={() => props.onControlChange(control === 'usage' ? null : 'usage')}>
        <Gauge size={18} color={control === 'usage' ? colors.textPrimary : colors.textMuted} />
      </Pressable>}
      {/* 上下文使用率环：点击浮出具体数值（PC 是同位置 hover 悬浮，手机无 hover 改点击） */}
      <Pressable accessibilityLabel={contextTipText} onPress={() => setShowContextTip((value) => !value)} style={styles.contextUsage}>
        <Svg width={RING_SIZE} height={RING_SIZE} viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} style={styles.contextRingSvg}>
          <Circle cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={RING_R} fill="none" stroke={colors.contextRingTrack} strokeWidth={RING_STROKE} />
          <Circle cx={RING_SIZE / 2} cy={RING_SIZE / 2} r={RING_R} fill="none" stroke={colors.contextRingProgress} strokeWidth={RING_STROKE} strokeLinecap="round"
            strokeDasharray={RING_CIRCUMFERENCE}
            strokeDashoffset={contextPercent === null ? RING_CIRCUMFERENCE : RING_CIRCUMFERENCE * (1 - contextPercent / 100)} />
        </Svg>
      </Pressable>
      <Pressable accessibilityRole="button" accessibilityLabel={`模型和思考等级，当前 ${activeModelName} ${THINKING_LABELS[thinking] ?? thinking}`}
        accessibilityState={{ expanded: modelMenuOpen, disabled: selecting || !models.length }}
        disabled={selecting || !models.length}
        style={[styles.composerIconButton, modelMenuOpen && styles.composerControlActive]}
        onPress={() => { setThinkingModel(undefined); props.onControlChange(modelMenuOpen ? null : 'model'); }}>
        <ComposerIcon kind="model" active={modelMenuOpen} />
      </Pressable>
      </>}
      {voice === 'recording' && <View style={styles.wave}><DictationWave /></View>}
      <Pressable accessibilityRole="button"
        accessibilityLabel={voice === 'recording' ? '停止录音' : voice === 'preparing' ? '正在准备麦克风' : voice === 'transcribing' ? '正在识别语音' : '语音输入'}
        accessibilityState={{ busy: voice === 'preparing' || voice === 'transcribing' }}
        disabled={compacting || voice === 'preparing' || voice === 'transcribing'}
        style={[styles.composerIconButton, voice === 'recording' && styles.voiceActive]}
        onPress={() => { props.onControlChange(null); void dictation.toggle(); }}>
        {voice === 'recording' ? <DictationStopIcon size={18} color={dictationRecording.foreground} />
          : voice === 'idle' ? <MicIcon size={18} color={colors.textSecondary} />
          : <SpinIcon size={18} color={colors.accent} />}
      </Pressable>
      <Pressable accessibilityLabel={showStop ? '停止' : '发送'} disabled={sendDisabled}
        onPress={() => { if (showStop) props.onStop(); else if (!dictation.finishForSend()) props.onSend(); }}
        style={({ pressed }) => [styles.sendButton, (pressed || sendDisabled) && commonStyles.dim, showStop && styles.stopButton]}>
        <SendIcon stop={showStop} />
      </Pressable>
    </View>
    {!!voiceNotice && <View accessibilityLiveRegion="polite" style={styles.voiceNotice}><Text style={styles.contextTipText}>{voiceNotice}</Text></View>}
    {showContextTip && <View accessibilityLiveRegion="polite" style={[styles.contextTip, shadow.sm]}><Text style={styles.contextTipText}>{contextTipText}</Text></View>}
    {/* 附件菜单：两个整行按钮上下排布（图片在上、文档在下），不套列表行的样式——
        选中后先收起菜单再唤系统选择器，避免选择器盖在菜单上 */}
    {control === 'attachment' && <View style={styles.attachmentMenu}>
      {ATTACHMENT_OPTIONS.map(([kind, label]) => <Pressable key={kind} accessibilityLabel={`选择${label}`}
        style={({ pressed }) => [styles.attachmentOption, pressed && styles.attachmentOptionPressed]}
        onPress={() => { props.onControlChange(null); props.onPickAttachments(kind); }}>
        <AttachmentKindIcon kind={kind} />
        <Text style={styles.attachmentOptionText}>{label}</Text>
      </Pressable>)}
    </View>}
    {control === 'usage' && !!provider && !!props.readAccountUsage &&
      <ProjectAccountUsage key={props.accountUsageScope} providerName={provider.name} read={props.readAccountUsage} />}
    {modelMenuOpen && <View style={styles.modelMenu}>
      {expandedModel
        ? <Pressable accessibilityLabel="返回模型列表" accessibilityRole="button" style={styles.menuBack} onPress={() => setThinkingModel(undefined)}>
          <ChevronIcon size={14} direction="left" color={colors.textSecondary} />
          <Text numberOfLines={1} style={styles.composerMenuTitle}>{expandedModel.name} · 思考等级</Text>
        </Pressable>
        : <Text style={styles.composerMenuTitle}>{provider?.name ?? '当前供应商'}</Text>}
      <ScrollView key={expandedModel?.id ?? 'models'} keyboardShouldPersistTaps="handled" style={styles.menuList}>
        {expandedModel ? levelsFor(expandedModel).map((level) => (
          <Pressable key={level} accessibilityRole="button" disabled={selecting}
            accessibilityState={{ selected: activeModel === expandedModel.id && thinking === level }}
            style={({ pressed }) => [styles.composerOption, activeModel === expandedModel.id && thinking === level && styles.selectedRow, pressed && styles.optionPressed]} onPress={() => void selectModel(expandedModel.id, level)}>
            <Text style={styles.composerOptionText}>{THINKING_LABELS[level] ?? level}</Text>
            {activeModel === expandedModel.id && thinking === level && <Icon name="check" size={iconSize.nav} color={colors.accent} />}
          </Pressable>
        )) : models.map((item) => (
          <View key={item.id} style={styles.modelMenuRow}>
            <Pressable accessibilityRole="button" disabled={selecting} accessibilityState={{ selected: activeModel === item.id }}
              style={({ pressed }) => [styles.composerOption, styles.modelMenuName, activeModel === item.id && styles.selectedRow, pressed && styles.optionPressed]} onPress={() => void selectModel(item.id)}>
              <Text style={styles.composerOptionText} numberOfLines={1}>{item.name}</Text>
              {activeModel === item.id && <Icon name="check" size={iconSize.nav} color={colors.accent} />}
            </Pressable>
            {!!levelsFor(item).length && <Pressable accessibilityRole="button" accessibilityLabel={`${item.name}的思考等级`}
              disabled={selecting} style={styles.levelArrow} onPress={() => setThinkingModel(item.id)}>
              {activeModel === item.id && <Text style={styles.currentLevel}>{THINKING_LABELS[thinking] ?? thinking}</Text>}
              <ChevronIcon size={16} direction="right" color={colors.textSecondary} />
            </Pressable>}
          </View>
        ))}
      </ScrollView>
    </View>}
    {control === 'permission' && <View style={styles.composerMenu}>
      {PERMISSION_OPTIONS.map(([value, label]) => <Pressable key={value} accessibilityRole="button" accessibilityState={{ selected: permission === value }} style={({ pressed }) => [styles.composerOption, permission === value && styles.selectedRow, pressed && styles.optionPressed]} onPress={() => { props.onSelectPermission(value); props.onControlChange(null); }}>
        <Text style={styles.composerOptionText}>{label}</Text>{permission === value && <Icon name="check" size={iconSize.nav} color={colors.accent} />}
      </Pressable>)}
    </View>}
    {/* 压缩蒙版：与桌面端同款（ChatInput.tsx:421-431）——整卡盖住 + 转圈 + 一句话。
        放在最后一个子元素：绝对定位的绘制顺序按兄弟先后，放中间会被下面展开的菜单盖住。
        输入此刻是禁用的（editable={!compacting}），蒙版把「为什么打不了字」说清楚 */}
    {compacting && <View style={styles.compactMask}>
      <SpinIcon size={iconSize.card} color={colors.accent} />
      <Text style={styles.compactMaskText}>正在整理上下文，请稍候…</Text>
    </View>}
  </View>;
});

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  // 左右与消息列/状态行/提问卡同一条线（chatInset）；上边距 0——桌面端 .input-card 也没有上边距，
  // 与上方内容的呼吸由状态行的 26px 提供，加了反而会在「有状态/无状态」两种情况下跳动
  composerCard: { marginHorizontal: chatInset, marginTop: 0, marginBottom: composerGap, padding: space.s1, borderRadius: 24 },
  composerGlass: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  compactMask: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 24, backgroundColor: colors.glassFillStrong, alignItems: 'center', justifyContent: 'center', flexDirection: 'row', gap: 8 },
  compactMaskText: { color: colors.textSecondary, fontSize: fontSize.sm, fontWeight: '500' },
  composerInput: { minHeight: 52, maxHeight: 130, paddingHorizontal: space.s3, paddingTop: 10, paddingBottom: 6, color: colors.textPrimary, fontSize: fontSize.base, lineHeight: 22, textAlignVertical: 'top' },
  composerToolbar: { minHeight: 38, paddingHorizontal: space.s1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  toolbarSpacer: { flex: 1 },
  modelMenu: { alignSelf: 'stretch', margin: space.s1, marginTop: 4 },
  menuList: { maxHeight: 180 },
  menuBack: { flexDirection: 'row', alignItems: 'center', minHeight: 38, paddingLeft: 10 },
  modelMenuRow: { flexDirection: 'row', alignItems: 'stretch' },
  modelMenuName: { flex: 1, minWidth: 0, gap: 6 },
  levelArrow: { minWidth: 44, minHeight: 42, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: 5, paddingHorizontal: 10 },
  currentLevel: { color: colors.textSecondary, fontSize: fontSize.caption },
  wave: { flex: 1, minWidth: 0, height: 26, justifyContent: 'center', overflow: 'hidden' },
  voiceActive: { backgroundColor: dictationRecording.background },
  voiceNotice: { alignSelf: 'center', maxWidth: '90%', backgroundColor: colors.glassFillStrong, borderRadius: radius.lg, paddingHorizontal: 10, paddingVertical: 6 },
  composerIconButton: { width: 26, height: 26, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center', backgroundColor: 'transparent' },
  composerControlActive: { backgroundColor: colors.composerActive },
  contextUsage: { marginLeft: 2, width: 30, height: 30, alignItems: 'center', justifyContent: 'center' },
  // PC 的 .ctx-ring svg：整体旋转 -90°，让进度从 12 点方向起画
  contextRingSvg: { transform: [{ rotate: '-90deg' }] },
  // 锚在左侧向右生长：圆环左边只剩约 100px，靠右锚定会把文字撩出屏幕外
  contextTip: { position: 'absolute', bottom: 52, left: 12, maxWidth: '85%', paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.lg, backgroundColor: colors.elevated },
  contextTipText: { color: colors.textPrimary, fontSize: fontSize.caption, fontWeight: '600' },
  sendButton: { marginRight: 6, width: 32, height: 32, borderRadius: radius.lg, backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center' },
  stopButton: { backgroundColor: colors.dangerBg },
  sendButtonText: { color: colors.textInverse, fontSize: fontSize.title, lineHeight: 18, fontWeight: '800' },
  composerMenu: { margin: space.s1, marginTop: 2, paddingTop: space.s1, maxHeight: 200 },
  composerMenuTitle: { paddingHorizontal: space.s2, paddingVertical: 6, color: colors.textMuted, fontSize: fontSize.caption, fontWeight: '600' },
  composerOption: { paddingHorizontal: 10, paddingVertical: 10, borderRadius: radius.lg, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  composerOptionText: { color: colors.textPrimary, fontSize: fontSize.body },
  // 附件菜单与手机 Web 一致：透明、内容宽度、横向排列。
  attachmentMenu: { margin: space.s1, marginTop: 2, flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'flex-start', gap: 8 },
  // minHeight 44 是移动端最小触控高度（PC 该行约 31px，手机上照搬会难点中）
  attachmentOption: { minHeight: 44, paddingHorizontal: space.s3, borderRadius: radius.lg, backgroundColor: 'transparent', flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  attachmentOptionPressed: { opacity: 0.6 },
  attachmentOptionText: { color: colors.textPrimary, fontSize: fontSize.xs },
  modelRow: { padding: 14, borderRadius: radius.lg, backgroundColor: colors.elevated, flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  optionPressed: { backgroundColor: colors.surfaceHover },
  selectedRow: { backgroundColor: colors.selectedRowBg },
  // 左内边距必须与 composerInput 的 paddingHorizontal 同值（s3=12），否则贴图缩略图比上下两行文字左缩进 4px
  attachmentPreview: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: space.s3, paddingTop: space.s2 },
  attachmentItem: { width: 58, height: 58, borderRadius: radius.lg, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  attachmentImage: { width: 58, height: 58 },
  attachmentName: { padding: 5, color: colors.textPrimary, fontSize: fontSize.ui11, textAlign: 'center' },
  attachmentRemove: { position: 'absolute', top: 0, right: 0, width: 20, height: 20, borderBottomLeftRadius: radius.lg, backgroundColor: colors.elevated, alignItems: 'center', justifyContent: 'center' },
});
