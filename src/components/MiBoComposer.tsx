import { miboComposerAction } from '../mibo/chat-outbox';
import { memo, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet, View } from 'react-native';
import { Text, TextInput } from './Typography';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import type { MintBotAttachment } from '../mibo/types';
import type { VoicePhase } from '../voice/voice-input';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { dictationRecording, chatInset, fontSize, radius, space } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { Glass } from './Glass';
import { DictationWave } from './DictationWave';
import { DictationStopIcon, MicIcon, PlusIcon, SendIcon, SpinIcon } from './icons';

const MIN_INPUT_HEIGHT = 32;
const MAX_INPUT_HEIGHT = 132;

type MiBoComposerProps = {
  draft: string;
  /** 主机的实际回复状态；只有旧主机的空输入框显示显式停止。 */
  busy: boolean;
  supportsContinuousChat?: boolean;
  /** 主机没连上：草稿照样能写，但发不出去（打断键也不给——远端已经够不着了） */
  sendDisabled?: boolean;
  /** 主机侧草稿附件（`view.draftAttachments`）：发送时跟着这条消息一起走 */
  attachments?: MintBotAttachment[];
  /** 选图片 / 选文本文件；没传就不显示「+」（离线时也不给） */
  onAddImage?: () => void;
  onAddFile?: () => void;
  onRemoveAttachment?: (id: string) => void;
  /** 取草稿附件的缩略图（主机按 id 返回 data URL） */
  attachmentImage?: (id: string) => Promise<string | undefined>;
  /** 语音输入：录音中 / 转写中；没传就不显示麦克风 */
  voice?: VoicePhase;
  ownTurnActive?: boolean;
  onVoice?: () => void;
  /** 卡片背后的模糊目标（Android 必须显式给，见 ChatScreen 的 BlurTargetView） */
  blurTarget?: RefObject<View | null>;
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
          <Text style={styles.attachmentRemoveText}>×</Text>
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
  draft, busy, supportsContinuousChat, sendDisabled, attachments, onAddImage, onAddFile, onRemoveAttachment, attachmentImage,
  voice = 'idle', ownTurnActive = false, onVoice, blurTarget, onDraftChange, onSend, onStop,
}: MiBoComposerProps) {
  const { colors, effectiveMode } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  const [menuOpen, setMenuOpen] = useState(false);
  const [contentHeight, setContentHeight] = useState(MIN_INPUT_HEIGHT);
  const inputHeight = draft ? Math.max(MIN_INPUT_HEIGHT, Math.min(MAX_INPUT_HEIGHT, Math.ceil(contentHeight))) : MIN_INPUT_HEIGHT;
  const hasText = draft.trim().length > 0;
  const hasContent = hasText || !!attachments?.length || voice !== 'idle';
  const action = miboComposerAction(supportsContinuousChat, busy, hasContent, !!sendDisabled);
  const stopping = action === 'stop';
  const inert = action === 'disabled';
  const canAttach = !!onAddImage && !!onAddFile && !sendDisabled;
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
          <Pressable style={styles.menuItem} onPress={() => pick(onAddImage)}><Text style={styles.menuText}>图片</Text></Pressable>
          <Pressable style={styles.menuItem} onPress={() => pick(onAddFile)}><Text style={styles.menuText}>文本文件</Text></Pressable>
        </View>
      )}
      {/* 与项目聊天输入卡同款结构：玻璃绝对定位铺满，内容直接铺在卡片上。
          早先用 `contentStyle` 让 Glass 当容器，内容高度会被它内部的 flex 链影响，
          卡片实际高度与写死的值对不上（表现就是「输入框像两行」）。 */}
      <View style={styles.card}>
        <Glass variant="liquid" blur composerOptics blurTarget={blurTarget} radius={24} intensity={8}
          sheen={false} elevated={false} fill={colors.liquidClearFill} style={StyleSheet.absoluteFill} />
        <OwnTurnLine visible={ownTurnActive && voice === 'idle'} color={colors.chatTurnLine} />
        {canAttach && (
          <Pressable accessibilityLabel="添加附件" accessibilityState={{ expanded: menuOpen }} hitSlop={6}
            style={({ pressed }) => [styles.add, pressed && commonStyles.dim]} onPress={() => setMenuOpen((open) => !open)}>
            <PlusIcon size={16} color={colors.textSecondary} />
          </Pressable>
        )}
        {voice === 'recording' ? <DictationWave /> : <TextInput value={draft} onChangeText={onDraftChange} maxLength={24000}
          placeholder={busy && supportsContinuousChat !== true ? '输入以引导当前回复…' : '给 MiBo 发送消息…'}
          placeholderTextColor={colors.textMuted} keyboardAppearance={effectiveMode}
          // 触屏键盘的回车用于换行，发送用右侧按钮；桌面 textarea 仍保留 Enter / Shift+Enter。
          multiline submitBehavior="newline" scrollEnabled={contentHeight > MAX_INPUT_HEIGHT}
          onContentSizeChange={({ nativeEvent }) => setContentHeight(nativeEvent.contentSize.height)}
          style={[styles.input, { height: inputHeight }]} />}
        {!!onVoice && (
          <Pressable accessibilityLabel={voice === 'preparing' ? '正在准备麦克风' : voice === 'recording' ? '停止录音' : voice === 'transcribing' ? '正在识别语音' : '语音输入'}
            accessibilityState={{ busy: voice === 'transcribing' || voice === 'preparing' }} disabled={voice === 'transcribing' || voice === 'preparing'} hitSlop={6}
            style={({ pressed }) => [styles.voice, voice === 'recording' && styles.voiceActive, pressed && commonStyles.dim]}
            onPress={onVoice}>
            {voice === 'preparing' || voice === 'transcribing' ? <SpinIcon size={18} color={colors.accent} />
              : voice === 'recording' ? <DictationStopIcon size={18} color={dictationRecording.foreground} />
              : <MicIcon size={18} color={colors.textSecondary} />}
          </Pressable>
        )}
        <Pressable accessibilityLabel={stopping ? '停止' : '发送'} accessibilityState={{ disabled: inert }}
          disabled={inert}
          style={({ pressed }) => [styles.send, stopping && styles.stop, (pressed || inert) && commonStyles.dim]}
          onPress={stopping ? onStop : onSend}>
          <SendIcon stop={stopping} />
        </Pressable>
      </View>
    </View>
  );
}

function OwnTurnLine({ visible, color }: { visible: boolean; color: string }) {
  const opacity = useRef(new Animated.Value(0)).current;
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
    const breathe = Animated.loop(Animated.sequence([fade(0.24, 980), fade(1, 1120)]), {
      resetBeforeIteration: false,
    });
    transition.start(({finished}) => { if (finished && visible) breathe.start(); });
    return () => { transition.stop(); breathe.stop(); };
  }, [opacity, visible, reduceMotion]);
  return <Animated.View pointerEvents="none" accessible={visible} accessibilityLiveRegion="polite"
    accessibilityLabel={visible ? 'MiBo 正在回复' : undefined}
    importantForAccessibility={visible ? 'yes' : 'no-hide-descendants'}
    style={[turnStyle.line, { opacity }]}>
    <Svg width="100%" height={2} viewBox="0 0 100 2" preserveAspectRatio="none">
      <Defs>
        <LinearGradient id="mibo-own-turn" x1="0%" x2="100%" y1="0%" y2="0%">
          <Stop offset="0%" stopColor={color} stopOpacity={0} />
          <Stop offset="30%" stopColor={color} stopOpacity={0.85} />
          <Stop offset="70%" stopColor={color} stopOpacity={0.85} />
          <Stop offset="100%" stopColor={color} stopOpacity={0} />
        </LinearGradient>
      </Defs>
      <Rect width="100" height="2" fill="url(#mibo-own-turn)" />
    </Svg>
  </Animated.View>;
}

const turnStyle = StyleSheet.create({ line: { position: 'absolute', top: 0, left: '18%', width: '64%', height: 2 } });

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
  attachmentRemoveText: { color: colors.textSecondary, fontSize: fontSize.caption },
  menu: { flexDirection: 'row', gap: 8, alignSelf: 'flex-start', marginHorizontal: space.s1, marginBottom: 2 },
  menuItem: {
    minHeight: 44, paddingHorizontal: space.s3, borderRadius: radius.lg,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },
  menuText: { color: colors.textPrimary, fontSize: fontSize.xs },
  card: { minHeight: 44, flexDirection: 'row', alignItems: 'flex-end', gap: 5, paddingHorizontal: space.s1, paddingVertical: 6, borderRadius: 24, marginBottom: 20 },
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
  send: {
    marginLeft: 2, marginRight: 6, width: 32, height: 32, borderRadius: radius.full,
    backgroundColor: colors.accent, alignItems: 'center', justifyContent: 'center',
  },
  stop: { backgroundColor: colors.dangerBg },
});
