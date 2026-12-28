import { useComposerFocus } from '../hooks/useComposerFocus';
import { composerGap } from '../theme/layout';
import { PackageButton } from "../screens/MiBoPackageHost";
import { miboComposerAction } from '../mibo/chat-outbox';
import { memo, useEffect, useId, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet, View, type ViewInstance } from 'react-native';
import type { TextInputProps } from 'react-native';
import { Text, TextInput } from './Typography';
import Svg, { Defs, G, LinearGradient, Mask, Path, Rect, Stop } from 'react-native-svg';
import type { MintBotAttachment } from '../mibo/types';
import type { VoicePhase } from '../voice/voice-input';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { dictationRecording, chatInset, fontSize, radius, space } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { Glass } from './Glass';
import { PressableScale } from './PressableScale';
import { DictationWave } from './DictationWave';
import { DictationStopIcon, Icon, MicIcon, PlusIcon, SendIcon, SpinIcon } from './icons';

const MIN_INPUT_HEIGHT = 32;
const MAX_INPUT_HEIGHT = 132;
const COMPOSER_RADIUS = 24;
// 纵向覆盖整行，横向在按钮之间分配空隙，避免发送键抢到语音和编辑区的触摸。
const composerHitSlop = {
  add: { top: 11, bottom: 11, left: 4, right: 5 },
  voice: { top: 8, bottom: 8, left: 5, right: 4 },
  send: { top: 8, bottom: 8, left: 3, right: 8 },
} as const;

type MiBoComposerProps = {
  draft: string;
  /** 主机的实际回复状态；只有旧主机的空输入框显示显式停止。 */
  busy: boolean;
  supportsContinuousChat?: boolean;
  /** 主机没连上：草稿照样能写，但发不出去（打断键也不给——远端已经够不着了） */
  uploadingPaste?: boolean;
  sendDisabled?: boolean;
  /** 主机侧草稿附件（`view.draftAttachments`）：发送时跟着这条消息一起走 */
  attachments?: MintBotAttachment[];
  /** 附件入口固定占位，未连接或缺少选择器时禁用。 */
  onAddImage?: () => void;
  onAddFile?: () => void;
  onRemoveAttachment?: (id: string) => void;
  /** 取草稿附件的缩略图（主机按 id 返回 data URL） */
  attachmentImage?: (id: string) => Promise<string | undefined>;
  /** 语音输入：录音中 / 转写中；没传就不显示麦克风 */
  voice?: VoicePhase;
  ownTurnActive?: boolean;
  onVoice?: () => void;
  selection?: TextInputProps['selection'];
  onSelectionChange?: TextInputProps['onSelectionChange'];
  /** 卡片背后的模糊目标（Android 必须显式给，见 ChatScreen 的 BlurTargetView） */
  blurTarget?: RefObject<ViewInstance | null>;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
};

/** 一个草稿附件：图片给缩略图，其余只给名字；右侧 × 移除。 */
const DraftAttachmentChip = memo(function DraftAttachmentChip({ attachment, loadImage, onRemove }: {
  attachment: MintBotAttachment;
  loadImage?: (id: string) => Promise<string | undefined>;
  onRemove?: (id: string) => void;
}) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [image, setImage] = useState<string>();
  useEffect(() => {
    if (!attachment.isImage || !loadImage) return;
    let alive = true;
    void loadImage(attachment.id)
      ?.then((source) => { if (alive && source) setImage(source); })
      .catch(() => { /* 缩略图取不到就只显示名字 */ });
    return () => { alive = false; };
  }, [attachment.id, attachment.isImage, loadImage]);
  return (
    <View style={styles.attachmentItem}>
      {image
        ? <Image source={{ uri: image }} style={styles.attachmentImage} />
        : <Text numberOfLines={3} style={styles.attachmentName}>{attachment.name}</Text>}
      {!!onRemove && (
        <Pressable accessibilityLabel={`移除 ${attachment.name}`} hitSlop={6} style={styles.attachmentRemove}
          onPress={() => onRemove(attachment.id)}>
          <Icon name="cross" size={12} color={colors.textSecondary} />
        </Pressable>
      )}
    </View>
  );
});

/**
 * MiBo 输入卡。
 *
 * 比项目聊天的输入卡简单：MiBo 没有权限 / 思考 / 模型 / 上下文环（那些在 MiBo 设置里），
 * 连续聊天始终保留发送键；旧主机空输入时仍显示显式停止。
 */
export function MiBoComposer({
  draft, busy, supportsContinuousChat, uploadingPaste, sendDisabled, attachments, onAddImage, onAddFile, onRemoveAttachment, attachmentImage,
  voice = 'idle', ownTurnActive = false, onVoice, selection, onSelectionChange, blurTarget, onDraftChange, onSend, onStop,
}: MiBoComposerProps) {
  const { colors, effectiveMode } = useTheme();
  const inputRef = useComposerFocus();
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  const [menuOpen, setMenuOpen] = useState(false);
  const [contentHeight, setContentHeight] = useState(MIN_INPUT_HEIGHT);
  const [edgeInset, setEdgeInset] = useState(COMPOSER_RADIUS);
  const inputHeight = draft ? Math.max(MIN_INPUT_HEIGHT, Math.min(MAX_INPUT_HEIGHT, Math.ceil(contentHeight))) : MIN_INPUT_HEIGHT;
  const hasText = draft.trim().length > 0;
  const hasContent = hasText || !!attachments?.length || voice !== 'idle';
  const action = miboComposerAction(supportsContinuousChat, busy, hasContent, !!sendDisabled);
  const stopping = action === 'stop';
  const inert = action === 'disabled';
  const canAttach = !!onAddImage && !!onAddFile && !sendDisabled;
  useEffect(() => {
    if (!canAttach) setMenuOpen(false);
  }, [canAttach]);
  const pick = (action?: () => void) => { setMenuOpen(false); action?.(); };
  return (
    <View style={styles.wrap}>
      {!!attachments?.length && (
        <View style={styles.chips}>
          {attachments.map((attachment) => (
            <DraftAttachmentChip key={attachment.id} attachment={attachment} loadImage={attachmentImage} onRemove={onRemoveAttachment} />
          ))}
        </View>
      )}
      {menuOpen && canAttach && (
        <View style={styles.menu}>
          {(['图片', '文档'] as const).map((label) => (
            <PressableScale key={label} accessibilityLabel={label} onPress={() => pick(label === '图片' ? onAddImage : onAddFile)}>
              <Glass variant="liquid" composerOptics radius={19} blur={!!blurTarget} blurTarget={blurTarget} intensity={8}
                sheen={false} elevated={false} fill={colors.liquidClearFill} contentStyle={styles.menuItem}>
                <Text style={styles.menuText}>{label}</Text>
              </Glass>
            </PressableScale>
          ))}
          <PackageButton slot="mibo.composer.actions" context={{text:draft}} onSelect={()=>setMenuOpen(false)} />
        </View>
      )}
      {/* 与项目聊天输入卡同款结构：玻璃绝对定位铺满，内容直接铺在卡片上。
          早先用 `contentStyle` 让 Glass 当容器，内容高度会被它内部的 flex 链影响，
          卡片实际高度与写死的值对不上（表现就是「输入框像两行」）。 */}
      <View style={turnStyle.frame}>
        <OwnTurnLine visible={ownTurnActive && voice === 'idle'} color={colors.chatTurnLine} edgeInset={edgeInset} />
        <View style={styles.card} onLayout={({ nativeEvent: { layout: { width, height } } }) => {
          // Match the rounded rectangle used by the native glass shader.
          setEdgeInset(Math.min(COMPOSER_RADIUS, width / 2, height / 2));
        }}>
          <Glass variant="liquid" blur composerOptics composerCastShade blurTarget={blurTarget} radius={COMPOSER_RADIUS} intensity={8}
            sheen={false} elevated={false} fill={colors.liquidClearFill} style={StyleSheet.absoluteFill} />
          <Pressable accessibilityRole="button" accessibilityLabel="添加附件" disabled={!canAttach}
            accessibilityState={{ disabled: !canAttach, expanded: canAttach && menuOpen }} hitSlop={composerHitSlop.add}
            style={({ pressed }) => [styles.add, pressed && commonStyles.dim]} onPress={() => setMenuOpen((open) => !open)}>
            <PlusIcon size={16} color={canAttach ? colors.textSecondary : colors.textMuted} />
          </Pressable>
          {voice === 'recording' ? <DictationWave /> : <TextInput ref={inputRef} editable={!uploadingPaste} value={draft} onChangeText={onDraftChange}
            selection={selection} onSelectionChange={onSelectionChange}
            placeholder={busy && supportsContinuousChat !== true ? '输入以引导当前回复...' : '给 MiBo 发送消息...'}
            placeholderTextColor={colors.textMuted} keyboardAppearance={effectiveMode}
            // 触屏键盘的回车用于换行，发送用右侧按钮；桌面 textarea 仍保留 Enter / Shift+Enter。
            multiline submitBehavior="newline" scrollEnabled={contentHeight > MAX_INPUT_HEIGHT}
            onContentSizeChange={({ nativeEvent }) => setContentHeight(nativeEvent.contentSize.height)}
            style={[styles.input, { height: inputHeight }]} />}
          {!!onVoice && (
            <Pressable accessibilityLabel={voice === 'preparing' ? '正在准备麦克风' : voice === 'recording' ? '停止录音' : voice === 'transcribing' ? '正在识别语音' : '语音输入'}
              accessibilityState={{ busy: voice === 'transcribing' || voice === 'preparing' }} disabled={voice === 'transcribing' || voice === 'preparing'} hitSlop={composerHitSlop.voice}
              style={({ pressed }) => [styles.voice, voice === 'recording' && styles.voiceActive, pressed && commonStyles.dim]}
              onPress={onVoice}>
              {voice === 'preparing' || voice === 'transcribing' ? <SpinIcon size={18} color={colors.accent} />
                : voice === 'recording' ? <DictationStopIcon size={18} color={dictationRecording.foreground} />
                : <MicIcon size={18} color={colors.textSecondary} />}
            </Pressable>
          )}
          <PressableScale accessibilityLabel={stopping ? '停止' : '发送'} disabled={inert} hitSlop={composerHitSlop.send}
            style={[styles.sendTarget, inert && commonStyles.dim]} innerStyle={[styles.send, stopping && styles.stop]}
            onPress={stopping ? onStop : onSend}>
            <SendIcon stop={stopping} />
          </PressableScale>
        </View>
      </View>
    </View>
  );
}

function OwnTurnLine({ visible, color, edgeInset }: { visible: boolean; color: string; edgeInset: number }) {
  const opacity = useRef(new Animated.Value(0)).current;
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const [reduceMotion, setReduceMotion] = useState(true);
  useEffect(() => {
    let mounted = true;
    const update = (value: boolean) => { if (mounted) setReduceMotion(value); };
    void AccessibilityInfo.isReduceMotionEnabled().then(update, () => {});
    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', update);
    return () => { mounted = false; sub.remove(); };
  }, []);
  useEffect(() => {
    const fade = (toValue: number, duration: number) => Animated.timing(opacity, {
      toValue, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true, isInteraction: false,
    });
    if (reduceMotion) {
      opacity.setValue(visible ? 1 : 0);
      return;
    }
    const transition = fade(visible ? 1 : 0, visible ? 280 : 220);
    const breathe = Animated.loop(Animated.sequence([fade(0, 980), Animated.delay(120), fade(1, 1120)]), {
      iterations: -1,
      resetBeforeIteration: false,
    });
    transition.start(({finished}) => { if (finished && visible) breathe.start(); });
    return () => { transition.stop(); breathe.stop(); };
  }, [opacity, visible, reduceMotion]);
  return <Animated.View pointerEvents="none" accessible={visible} accessibilityLiveRegion="polite"
    accessibilityLabel={visible ? 'MiBo 正在回复' : undefined}
    importantForAccessibility={visible ? 'yes' : 'no-hide-descendants'}
    style={[turnStyle.line, { left: edgeInset, right: edgeInset, opacity }]}>
    <Svg width="100%" height={TURN_GLOW_HEIGHT} viewBox={`0 0 100 ${TURN_GLOW_HEIGHT}`} preserveAspectRatio="none">
      <Defs>
        <LinearGradient id={`${uid}-ends`} x1="0%" y1="0%" x2="100%" y2="0%">
          <Stop offset="0%" stopColor="white" stopOpacity={0} />
          <Stop offset="2.5%" stopColor="white" stopOpacity={0.28} />
          <Stop offset="6%" stopColor="white" stopOpacity={0.66} />
          <Stop offset="15%" stopColor="white" stopOpacity={0.87} />
          <Stop offset="50%" stopColor="white" stopOpacity={1} />
          <Stop offset="85%" stopColor="white" stopOpacity={0.87} />
          <Stop offset="94%" stopColor="white" stopOpacity={0.66} />
          <Stop offset="97.5%" stopColor="white" stopOpacity={0.28} />
          <Stop offset="100%" stopColor="white" stopOpacity={0} />
        </LinearGradient>
        <Mask id={`${uid}-fade`} maskType="alpha" x={0} y={0} width={100} height={TURN_GLOW_HEIGHT}
          maskUnits="userSpaceOnUse">
          <Rect width={100} height={TURN_GLOW_HEIGHT} fill={`url(#${uid}-ends)`} />
        </Mask>
      </Defs>
      {/* Nested half-ellipses soften the boundary without flattening the ends. */}
      <G mask={`url(#${uid}-fade)`}>
        {TURN_ARC_LAYERS.map(({rise, opacity: alpha}) => (
          <Path key={rise} d={`M0 ${TURN_GLOW_HEIGHT} A50 ${rise} 0 0 1 100 ${TURN_GLOW_HEIGHT} Z`}
            fill={color} fillOpacity={alpha} />
        ))}
      </G>
    </Svg>
  </Animated.View>;
}

const TURN_GLOW_HEIGHT = 6;
const TURN_EDGE_OVERLAP = 1;
const TURN_ARC_STEPS = 20;
const TURN_ARC_LAYERS = Array.from({length: TURN_ARC_STEPS}, (_, i) => {
  const depth = i / (TURN_ARC_STEPS - 1);
  return {rise: TURN_GLOW_HEIGHT * (1 - i / TURN_ARC_STEPS), opacity: 0.025 + 0.175 * depth ** 1.5};
});
const turnStyle = StyleSheet.create({
  // Let the bright ramp go a hair under the glass, which is painted after
  // the halo. This removes the antialiased seam without drawing a lower glow.
  frame: { marginTop: -TURN_GLOW_HEIGHT, paddingTop: TURN_GLOW_HEIGHT },
  line: { position: 'absolute', top: TURN_EDGE_OVERLAP, height: TURN_GLOW_HEIGHT },
});

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  // 外边距、圆角、内边距与项目聊天的输入卡同口径（chatInset / 24 / s1 / 下 26）
  wrap: { paddingHorizontal: chatInset },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingHorizontal: space.s1, paddingTop: space.s2 },
  attachmentItem: {
    width: 58, height: 58, borderRadius: radius.lg, backgroundColor: colors.surfaceAlt,
    alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
  },
  attachmentImage: { width: 58, height: 58 },
  attachmentName: { padding: 5, color: colors.textPrimary, fontSize: fontSize.ui11, textAlign: 'center' },
  attachmentRemove: {
    position: 'absolute', top: 0, right: 0, width: 20, height: 20,
    borderBottomLeftRadius: radius.lg, backgroundColor: colors.elevated, alignItems: 'center', justifyContent: 'center',
  },
  menu: { flexDirection: 'row', gap: 8, alignSelf: 'flex-start', marginHorizontal: space.s1, marginBottom: 6 },
  menuItem: {
    minHeight: 38, paddingHorizontal: space.s3,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },
  menuText: { color: colors.textPrimary, fontSize: fontSize.sm },
  card: { minHeight: MIN_INPUT_HEIGHT + space.s2 * 2, flexDirection: 'row', alignItems: 'flex-end', gap: 5, paddingHorizontal: space.s1, paddingVertical: space.s2, borderRadius: COMPOSER_RADIUS, marginBottom: composerGap },
  add: { width: 26, height: 26, marginBottom: 3, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  // 单行时与发送键同高；更多行增长到上限后由输入区内部滚动。
  input: {
    flexGrow: 1, flexShrink: 1, minHeight: MIN_INPUT_HEIGHT, maxHeight: MAX_INPUT_HEIGHT, paddingHorizontal: 0, paddingVertical: 6,
    color: colors.textPrimary, fontSize: fontSize.base, lineHeight: 20,
    includeFontPadding: false, textAlignVertical: 'top',
  },
  // 与发送键同高同形（32 / 正圆），图标 18：原来 26 的按钮配 16 的图标在它旁边显小
  voice: { width: 32, height: 32, borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  voiceActive: { backgroundColor: dictationRecording.background, borderRadius: radius.lg },
  // 桌面 `.send-btn` 是 32×32 + 8px 圆角；这里按你的要求做成正圆
  sendTarget: { marginLeft: 2, marginRight: 6, width: 32, height: 32 },
  send: { borderRadius: radius.full, backgroundColor: colors.accent },
  stop: { backgroundColor: colors.dangerBg },
});
