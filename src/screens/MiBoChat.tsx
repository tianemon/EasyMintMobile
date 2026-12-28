import { ProbeImage } from '../components/GlassProbe';
import { BottomPull, listOverScrollMode } from '../components/BottomPull';
import { chatHistoryAnchor, isAwayFromChatBottom, type ChatScrollActions } from '../session/chat-scroll';
import { deliveryLabel, deliverySize, isPhotoAttachment } from '../mibo/delivery-card';
import { hasReadReceipt } from '../mibo/chat-args';
import { ImageDots } from '../components/GeneratedImages';
import Svg, { ClipPath, Defs, Path } from 'react-native-svg';
import { connectionTarget, type ConnectionTarget } from '../mibo/host-connections';
import { Button } from '../components/Button';
import { memo, useId, useEffect, useLayoutEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Animated, Easing } from 'react-native';
import type { ReactNode, Ref } from 'react';
import { FlatList, Image, Modal, useWindowDimensions, Pressable, StyleSheet, View, type ViewInstance } from 'react-native';
import { Text } from '../components/Typography';
import type { GestureResponderEvent, ListRenderItemInfo } from 'react-native';
import { Fragment } from "react";
import { PackageButton } from "./MiBoPackageHost";
import { QuoteMessageAction, ReactionMessageAction, type MessageMenuPoint } from '../components/MiBoMessageActions';
import { MiBoBody } from '../components/markdown/MessageWindow';
import { MarkdownView } from '../components/markdown/MarkdownView';
import { MiBoChatAvatar } from '../components/MiBoChatAvatar';
import type { MintBotStyle } from '../mibo/types';
import { CheckIcon, CopyIcon } from '../components/icons';
import { CornerDownRight, RotateCw } from 'lucide-react-native';
import type { MintBotChatMessage } from '../mibo/types';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, radius, space } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { voiceTimeline, type MiBoTimelineRow, type MobileVoiceCard } from '../mibo/voice-cards';
import { MiBoFileCatch } from './MiBoFileCatch';
import { fileTargets, type WatchThrows } from '../mibo/pet-throw';
import { MiBoChatVoiceCard } from './MiBoChatVoiceCard';

type Rpc = <T>(method: string, args?: unknown[]) => Promise<T> | undefined;

/** Match the desktop three-tile preview. Mount hidden delivery images only on expansion. */
function PhotoGrid({ count, outgoing, render }: {
  count: number; outgoing: boolean; render: (index: number, size: number) => ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const { width } = useWindowDimensions();
  const styles = useThemedStyles(makeStyles);
  const size = Math.min(112, Math.floor((width - chatInset * 2 - 24) / 3));
  const folded = count > 3 && !expanded;
  return <View style={{ alignItems: outgoing ? 'flex-end' : 'flex-start' }}>
    <View style={{ width: Math.min(3, count) * (size + 6) - 6, flexDirection: 'row', flexWrap: 'wrap',
      gap: 6, marginBottom: folded ? 6 : 0 }}>
      {Array.from({ length: folded ? 3 : count }, (_, index) => {
        const stack = folded && index === 2;
        return <View key={index} style={{ width: size }}>
          {stack && [6, 3].map(offset => <View key={offset} pointerEvents="none"
            style={[styles.photoLayer, { top: offset, left: offset, width: size, height: size }]} />)}
          {render(index, size)}
          {stack && <Pressable accessibilityRole="button" accessibilityLabel={'展开全部 ' + count + ' 张图片'}
            onPress={() => setExpanded(true)} hitSlop={5} style={[styles.morePhotos, { top: size - 35 }]}>
            <Text style={styles.moreText}>+{count - 3}</Text>
          </Pressable>}
        </View>;
      })}
    </View>
    {expanded && count > 3 && <Pressable accessibilityRole="button" hitSlop={6} onPress={() => setExpanded(false)}>
      <Text style={styles.collapsePhotos}>收起图片</Text>
    </Pressable>}
  </View>;
}

/**
 * 已发送的附件（桌面端 `SentAttachments` 同款）：图片按 `sent-attachment-images` 现拉，文件只列名字。
 *
 * 图片像素不随 `view` 下发（那样每次重拉都要带 base64），所以按消息引用单独取一次并留在组件里。
 */
const MiBoSentAttachments = memo(function MiBoSentAttachments({ messageRef, imageCount, fileNames, rpc, onLongPress, onPreview, onSaveImage }: {
  onSaveImage?: (uri: string) => void;
  onPreview: (visible: boolean) => void;
  messageRef: string; imageCount: number; fileNames: string[]; rpc: Rpc;
  onLongPress?: (event: GestureResponderEvent) => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const [images, setImages] = useState<string[]>([]);
  const [preview, setPreview] = useState<string>();
  useLayoutEffect(() => () => setPreview(undefined), []);
  useEffect(() => {
    if (!preview) return;
    onPreview(true);
    return () => onPreview(false);
  }, [preview, onPreview]);

  useEffect(() => {
    setImages([]);
    if (!imageCount) return;
    let alive = true;
    const pending = rpc<string[]>('sent-attachment-images', [messageRef]);
    if (!pending) return;
    void pending
      .then((list) => { if (alive) setImages(list ?? []); })
      .catch(() => { /* 取不到就只显示文件名，不打断阅读 */ });
    return () => { alive = false; };
  }, [imageCount, messageRef, rpc]);

  if (!images.length && !fileNames.length) return null;
  const tile = (index: number, size?: number) => {
    const uri = images[index];
    return <Pressable accessibilityRole="imagebutton" accessibilityLabel={'图片 ' + (index+1)}
      accessibilityHint="轻点预览，长按保存" onPress={() => setPreview(uri)}
      onLongPress={onSaveImage ? () => onSaveImage(uri) : onLongPress}>
      <Image source={{ uri }} style={[styles.sentImage, size ? {width:size,height:size} : null]} resizeMode="cover" />
    </Pressable>;
  };
  return (
    <View style={styles.attachments}>
      {images.length > 1 ? <PhotoGrid count={images.length} outgoing render={tile} /> : images.length === 1 && tile(0)}
      {!!fileNames.length && <Pressable disabled={!onLongPress} onLongPress={onLongPress}>
        <Text style={styles.attachment}>{fileNames.join('、')}</Text>
      </Pressable>}
      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(undefined)}>
        <ProbeImage><Pressable style={styles.previewBackdrop} onPress={() => setPreview(undefined)}>
          {!!preview && <Image source={{ uri: preview }} style={styles.previewImage} resizeMode="contain" />}
        </Pressable></ProbeImage>
      </Modal>
    </View>
  );
});

/**
 * 刚发出、主机还没确认的消息：从下往上滑入并淡入（200ms / easeOutCubic / 14px）。
 *
 * 这是 Reanimated 的 `SlideInDown` 同一条曲线；本项目没有动画依赖，为这一条入场引入
 * reanimated + worklets（3MB+、要 prebuild）不值，内置 Animated 走 native driver 效果一致。
 */
const SendingRow = memo(function SendingRow({ children }: { children: ReactNode }) {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1, duration: 200, easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start();
  }, [progress]);
  return <Animated.View style={{
    opacity: progress,
    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }],
  }}>{children}</Animated.View>;
});

/** 回复气泡下的「复制」（桌面端 `CopyBubbleBtn` 同款）；复制完给一秒反馈。 */
const CopyAction = memo(function CopyAction({ text }: { text: string }) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={copied ? '已复制' : '复制'} hitSlop={8}
      style={styles.copyAction} onPress={() => {
        void Clipboard.setStringAsync(text).then(() => {
          setCopied(true);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => setCopied(false), 2000);
        }).catch(() => { /* 剪贴板不可用时不给反馈 */ });
      }}>
      {copied ? <CheckIcon size={13} color={colors.success} /> : <CopyIcon size={13} color={colors.textSecondary} />}
    </Pressable>
  );
});

/**
 * 一条 MiBo 消息（桌面端 `ChatLine` 的对齐版）。
 *
 * 用户消息靠右成气泡，附件与引用话题在气泡上方；MiBo 的回复靠左、正文走 markdown。
 * 交付文件可点：短按只读预览，长按保存。
 */
// 单行的四角由气泡高度限制在半圆。多行与带表情的消息共用同一上限。
const MIBO_BUBBLE_RADIUS = 24;
const REACTION_SIZE = 25;
const REACTION_OFFSET = -REACTION_SIZE / 2;
const REACTION_GAP = 1;

function BubbleNotch({ outgoing, fill }: { outgoing: boolean; fill: string }) {
  const [size, setSize] = useState({width:0,height:0});
  const { width:w, height:h } = size;
  const outline = 'bubble-' + useId().replace(/[^a-z0-9_-]/gi,'');
  const r = Math.min(MIBO_BUBBLE_RADIUS, w / 2, h / 2);
  const arc = `A${r} ${r} 0 0 1`;
  const shape = `M${r} 0H${w-r}${arc} ${w} ${r}V${h-r}${arc} ${w-r} ${h}H${r}${arc} 0 ${h-r}V${r}${arc} ${r} 0Z`;
  const cut = REACTION_SIZE / 2 + REACTION_GAP;
  const x = outgoing ? REACTION_SIZE / 2 + REACTION_OFFSET : w - REACTION_SIZE / 2 - REACTION_OFFSET;
  const y = REACTION_SIZE / 2 + REACTION_OFFSET;
  const hole = `M${x-cut} ${y}a${cut} ${cut} 0 1 0 ${2 * cut} 0a${cut} ${cut} 0 1 0 ${-2 * cut} 0Z`;
  return <View pointerEvents="none" style={StyleSheet.absoluteFill} onLayout={({nativeEvent:{layout}}) => {
    const {width,height} = layout;
    setSize(current => current.width === width && current.height === height ? current : {width,height});
  }}>
    {w > 0 && h > 0 && <Svg width={w} height={h}>
      <Defs><ClipPath id={outline}><Path d={shape} /></ClipPath></Defs>
      <Path d={shape + hole} fill={fill} fillRule="evenodd" clipPath={`url(#${outline})`} />
    </Svg>}
  </View>;
}

function GeneratedPhoto({ id, load, fallback, open, save, size }: {
  size?: number;
  id: string; load: (id: string) => Promise<string>; fallback: ReactNode;
  open?: (id: string) => void; save?: (id: string) => void;
}) {
  const [uri, setUri] = useState<string>();
  const [ratio, setRatio] = useState(1);
  useEffect(() => {
    let active = true;
    setUri(undefined);
    setRatio(1);
    void load(id).then(value => { if (active) setUri(value); }).catch(() => { if (active) setUri(''); });
    return () => { active = false; };
  }, [load, id]);
  if (uri === '') return <>{fallback}</>;
  return <Pressable accessibilityRole="button" accessibilityLabel="图片" accessibilityHint="轻点预览，长按保存"
    accessibilityActions={[{name:'save',label:'保存图片'}]}
    onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'save') save?.(id); }}
    onPress={() => open?.(id)} onLongPress={() => save?.(id)}>
    {uri ? <Image source={{uri}} resizeMode={size ? "cover" : "contain"} style={{width: size ?? Math.min(260, 340 * ratio), maxWidth:'100%', aspectRatio:size ? 1 : ratio, borderRadius:radius.lg}}
      onLoad={({nativeEvent:{source}}) => { if (source.height && source.width) setRatio(source.width / source.height); }}
      onError={() => setUri('')} /> : <View style={{ width:size ?? 108, height:size ?? 192 }} />}
  </Pressable>;
}

const MiBoMessageRow = memo(function MiBoMessageRow({ targets, onPreview, message, name, appearance, rpc, read, onReply, onUserMenu, onReact, supportsMessageReply, onOpenTopic, loadGenerated, onOpenDelivery, onSaveDelivery, onSaveImage, onOpenChannel, onPressAvatar }: {
  targets: ReturnType<typeof fileTargets<ViewInstance>>; onPreview: (visible: boolean) => void;
  message: MintBotChatMessage; name: string; appearance?: MintBotStyle; rpc: Rpc;
  /** 这条是本机发的、且主机已写进时间线（桌面端 `mintbot.messageRead` 同款） */
  read?: boolean;
  onReply?: (message: MintBotChatMessage) => void;
  onUserMenu?: (message: MintBotChatMessage, point?: MessageMenuPoint) => void;
  onReact?: (ref: string) => void;
  supportsMessageReply?: boolean;
  onOpenTopic?: (topicId: string) => void;
  loadGenerated?: (id: string) => Promise<string>;
  onOpenDelivery?: (id: string) => void;
  onSaveDelivery?: (id: string) => void;
  onSaveImage?: (uri: string) => void;
  onOpenChannel?: (target: ConnectionTarget) => void;
  onPressAvatar?: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  // 桌面端口径：有文件名就用文件名；没有图片时才把 `attachments` 当文件名用
  const fileNames = message.attachedFileNames ?? (!message.imageCount && message.attachments ? [message.attachments] : []);
  const deliveries = message.files ?? [];
  // Image attachments live outside the bounded text viewport.
  const photos = deliveries.filter(file => isPhotoAttachment(file.path));
  const files = deliveries.filter(file => !isPhotoAttachment(file.path));
  const hasBody = !!(message.text?.trim() || files.length || message.quote || (message.role === 'user' && message.issue));
  const published = !message.platform && !message.ref.startsWith('pending:');
  const origin=message.platform && <Text style={styles.topic}>{message.platform==='qq'?'QQ':'微信'}</Text>;
  const canQuote = published && !!onReply && (supportsMessageReply || !!message.noticeId);
  const quote = message.quote && <View style={styles.quoted}>
    <Text numberOfLines={2} style={styles.quotedText}>
      {message.quote.role === 'assistant' ? name : '你'}{' · '}{message.quote.text || '附件'}
    </Text>
  </View>;
  const delivery = (file: { id: string; path: string; size?: number }, size?: number) => {
    const {name, type} = deliveryLabel(file.path);
    const card = <Pressable key={file.id} collapsable={false}
      ref={node => node && published ? targets.register(file.id, node) : undefined}
      style={styles.deliveryCard} accessibilityRole="button"
      accessibilityLabel={name + '，' + type + '，' + deliverySize(file.size)} accessibilityHint="轻点预览，长按保存"
      accessibilityActions={[{name:'save',label:'保存文件'}]}
      onAccessibilityAction={e => { if (e.nativeEvent.actionName === 'save') onSaveDelivery?.(file.id); }}
      onPress={() => onOpenDelivery?.(file.id)} onLongPress={() => onSaveDelivery?.(file.id)}>
      <Text numberOfLines={1} ellipsizeMode="tail" style={styles.delivery}>{name}</Text>
      <Text numberOfLines={1} style={styles.deliveryMeta}>{type}{' · ' + deliverySize(file.size)}</Text>
    </Pressable>;
    if (isPhotoAttachment(name) && loadGenerated) {
      return <GeneratedPhoto key={file.id} id={file.id} size={size} load={loadGenerated} fallback={card}
        open={onOpenDelivery} save={onSaveDelivery} />;
    }
    return card;
  };
  const renderFile = (file: typeof deliveries[number], size?: number) => <Fragment key={file.id}>
    {delivery(file, size)}
    <PackageButton compact slot="mibo.file.actions" context={{file:{id:file.id,name:deliveryLabel(file.path).name}}}/>
  </Fragment>;
  const renderPhotos = (outgoing: boolean, reaction?: string) => {
    if (!photos.length) return null;
    const badge = !hasBody && reaction;
    return <View style={[styles.photo, outgoing && styles.outgoingPhoto, !!badge && styles.hasReaction]}>
      {photos.length === 1 ? renderFile(photos[0]) : <PhotoGrid outgoing={outgoing} count={photos.length}
        render={(index, size) => renderFile(photos[index], size)} />}
      {!!badge && <View pointerEvents="none" style={[styles.reactionBadge, outgoing ? styles.userBubbleBadge : styles.assistantBubbleBadge]}>
        <Text allowFontScaling={false} style={styles.reactionGlyph}>{badge}</Text>
      </View>}
    </View>;
  };
  if (message.role === 'user') {
    const canOpenMenu = !message.platform && !!onUserMenu && (canQuote || !!message.text.trim());
    const openMenu = canOpenMenu ? (event: GestureResponderEvent) =>
      onUserMenu?.(message, { x: event.nativeEvent.pageX, y: event.nativeEvent.pageY }) : undefined;
    return (
      <View style={styles.row}>
        {origin}
        {!!message.replyTopic && (
          <Pressable disabled={!onOpenTopic} onPress={() => onOpenTopic?.(message.replyTopic!.id)} style={styles.topicLink}>
            <CornerDownRight size={12} color={colors.textMuted} />
            <Text numberOfLines={1} style={styles.topic}>{message.replyTopic.title}</Text>
          </Pressable>
        )}
        <MiBoSentAttachments onSaveImage={onSaveImage} onPreview={onPreview} messageRef={message.ref} imageCount={message.imageCount ?? 0} fileNames={fileNames} rpc={rpc} onLongPress={openMenu} />
        {renderPhotos(true, message.reaction)}
        {hasBody && (
          <Pressable onLongPress={openMenu} accessible={canOpenMenu && !deliveries.length}
            accessibilityHint={canOpenMenu ? "长按显示消息操作" : undefined}
            accessibilityActions={canOpenMenu ? [{ name: 'messageMenu', label: '显示消息操作' }] : undefined}
            onAccessibilityAction={event => { if (event.nativeEvent.actionName === 'messageMenu') onUserMenu?.(message); }}
            style={[styles.bubble, styles.userBubble, !!message.reaction && styles.hasReaction,
            !!message.reaction && styles.transparentBubble]}>
            {!!message.reaction && <BubbleNotch outgoing fill={colors.miboUserBubbleBg} />}
            {!!message.reaction && <View pointerEvents="none" style={[styles.reactionBadge, styles.userBubbleBadge]}>
              <Text allowFontScaling={false} accessibilityLabel={name + ' 的表情：' + message.reaction} style={styles.reactionGlyph}>{message.reaction}</Text>
            </View>}
            {quote}
            {!!message.text && <MiBoBody.Provider value><MarkdownView variant="mibo" text={message.text} user /></MiBoBody.Provider>}
            {files.map(file => renderFile(file))}
            {!!message.issue && <Text style={styles.issue}>{message.issue}</Text>}
          </Pressable>
        )}
        {read && <Text style={styles.readReceipt}>已读</Text>}
      </View>
    );
  }
  const target = message.text && connectionTarget(message.text);
  return (
    <View style={styles.row}>
      <View style={styles.identity}>
        <MiBoChatAvatar appearance={appearance} size={28} onPress={onPressAvatar} />
        <Text style={styles.name}>{name}</Text>{origin}
      </View>
      {hasBody && <View style={[styles.bubble, styles.replyBubble, !!message.userReaction && [styles.hasReaction, styles.transparentBubble]]}>
        {!!message.userReaction && <BubbleNotch outgoing={false} fill={colors.miboReplyBubbleBg} />}
        {!!message.userReaction && <View pointerEvents="none" style={[styles.reactionBadge, styles.assistantBubbleBadge]}>
          <Text allowFontScaling={false} accessibilityLabel={'你的表情：' + message.userReaction} style={styles.reactionGlyph}>{message.userReaction}</Text>
        </View>}
        {quote}
        {!!message.text && <MiBoBody.Provider value><MarkdownView variant="mibo" text={message.text} /></MiBoBody.Provider>}
        {!!target && !!onOpenChannel && <Button compact secondary label={target.clear ? '核对记录清除范围' : '打开连接设置'}
          onPress={() => onOpenChannel(target)} />}
        {files.map(file => renderFile(file))}
      </View>}
      {renderPhotos(false, message.userReaction)}
      {(!!message.text || canQuote || !!onReact) && (
        <View style={styles.replyActions}>
          {!!message.text && <CopyAction text={message.text} />}
          {canQuote && <QuoteMessageAction onPress={() => onReply?.(message)} />}
          {!!message.text&&<PackageButton compact slot="mibo.message.actions" context={{text:message.text,messageRef:message.ref}}/>}
          {published && !!onReact && <ReactionMessageAction onPress={() => onReact(message.ref)} />}
        </View>
      )}
    </View>
  );
});

export type MiBoChatActions = ChatScrollActions;

type MiBoChatProps = {
  actionsRef?: Ref<MiBoChatActions>;
  watchThrows?: WatchThrows;
  generatingImage?: string;
  working?: boolean;
  /** 最新在前（inverted 列表） */
  messages: MintBotChatMessage[];
  voiceCards: readonly MobileVoiceCard[];
  outgoing: readonly { id:string; status:'pending'|'received'|'failed'; error?:string }[];
  onRetry?: (requestId:string) => void;
  name: string;
  bottomInset: number;
  topInset: number;
  readReceiptIds: ReadonlySet<string>;
  /** 主机说还有更早的消息 */
  hasOlder?: boolean;
  onLoadOlder?: () => void;
  rpc: Rpc;
  appearance?: MintBotStyle;
  onReply?: (message: MintBotChatMessage) => void;
  onUserMenu?: (message: MintBotChatMessage, point?: MessageMenuPoint) => void;
  onReact?: (ref: string) => void;
  supportsMessageReply?: boolean;
  onOpenTopic?: (topicId: string) => void;
  /** 点交付文件：取回内容后只读预览 */
  loadGenerated?: (id: string) => Promise<string>;
  onOpenDelivery?: (id: string) => void;
  onSaveDelivery?: (id: string) => void;
  onSaveImage?: (uri: string) => void;
  /** 点头像（桌面端进形象设置） */
  onOpenChannel?: (target: ConnectionTarget) => void;
  onPressAvatar?: () => void;
  onAwayFromBottomChange?: (away: boolean) => void;
};

/** MiBo 聊天视图：贴底的倒置列表。 */
export const MiBoChat = memo(function MiBoChat({ watchThrows, working, generatingImage, messages, outgoing, onRetry, voiceCards, name, appearance, bottomInset, topInset, readReceiptIds, hasOlder, onLoadOlder, rpc, onReply, onUserMenu, onReact, supportsMessageReply, onOpenTopic, loadGenerated, onOpenDelivery, onSaveDelivery, onSaveImage, onOpenChannel, onPressAvatar, onAwayFromBottomChange, actionsRef }: MiBoChatProps) {
  const styles = useThemedStyles(makeStyles);
  const {colors}=useTheme();
  const [imageOpen, setImageOpen] = useState(false);
  const targets = useMemo(fileTargets<ViewInstance>, []);
  const rows = useMemo(() => voiceTimeline(messages, voiceCards), [messages, voiceCards]);
  const listRef = useRef<FlatList<MiBoTimelineRow<MintBotChatMessage>>>(null);
  useImperativeHandle(actionsRef, () => ({
    scrollToBottom: () => listRef.current?.scrollToOffset({ offset: 0, animated: true }),
  }), []);
  const [awayFromBottom, setAwayFromBottom] = useState(false);
  useEffect(() => { onAwayFromBottomChange?.(awayFromBottom); }, [awayFromBottom, onAwayFromBottomChange]);
  // 乐观消息一出现就贴底：用户可能正往上翻，自己发的消息必须看得见
  const pendingCount = useMemo(() => messages.reduce((count, message) =>
    count + (message.ref.startsWith('pending:') ? 1 : 0), 0), [messages]);
  const lastPending = useRef(pendingCount);
  useEffect(() => {
    if (pendingCount > lastPending.current) listRef.current?.scrollToOffset({ offset: 0, animated: true });
    lastPending.current = pendingCount;
  }, [pendingCount]);
  return (
    <View style={styles.list}>
      <BottomPull inverted>
      <FlatList
        showsVerticalScrollIndicator={false}
        overScrollMode={listOverScrollMode}
        ref={listRef}
        onScroll={(event) => {
          targets.moved();
          setAwayFromBottom(isAwayFromChatBottom(event.nativeEvent.contentOffset.y));
        }}
        onScrollBeginDrag={targets.moved} onContentSizeChange={targets.moved}
        scrollEventThrottle={32}
        inverted
        keyboardShouldPersistTaps="handled"
        // 读历史时才固定可见项：转写晚到时不挪走正在看的消息。
        // 在底部让 inverted 自然贴底，避免原生先补偿输入框高度再滚回零。
        maintainVisibleContentPosition={chatHistoryAnchor(awayFromBottom)}
        style={styles.list}
        data={rows}
        ListHeaderComponent={generatingImage ? <ImageDots id={generatingImage} /> : undefined}
        keyExtractor={(item) => 'message' in item && item.message.role === 'user' && item.message.requestId
          ? 'request:' + item.message.requestId : item.key}
        renderItem={({ item: entry }: ListRenderItemInfo<MiBoTimelineRow<MintBotChatMessage>>) => {
          if ("voice" in entry) return <MiBoChatVoiceCard card={entry.voice} rpc={rpc} />;
          const item = entry.message;
          const row = <MiBoMessageRow targets={targets} onPreview={setImageOpen} message={item} name={name} appearance={appearance} rpc={rpc}
            read={hasReadReceipt(item, readReceiptIds)} onReply={onReply} onUserMenu={onUserMenu} onReact={onReact} supportsMessageReply={supportsMessageReply} onOpenTopic={onOpenTopic}
            loadGenerated={loadGenerated} onOpenDelivery={onOpenDelivery} onSaveDelivery={onSaveDelivery} onSaveImage={onSaveImage} onOpenChannel={onOpenChannel} onPressAvatar={onPressAvatar} />;
          if (!item.ref.startsWith('pending:')) return row;
          const local = outgoing.find(r => r.id === item.requestId);
          if (local?.status === 'pending') return <SendingRow>{row}</SendingRow>;
          if (local?.status === 'failed') return <View>{row}<Pressable accessibilityRole="button" disabled={!onRetry}
            accessibilityLabel="重新发送这条消息" accessibilityHint={local.error} hitSlop={4}
            style={({pressed})=>[styles.retryChip,pressed&&{opacity:0.6}]} onPress={() => onRetry?.(local.id)}>
              <Text style={styles.retryReason}>{local.error || '未确认送达'}</Text>
              {!!onRetry && <><RotateCw size={14} color={colors.accent}/><Text style={styles.retryAction}>重发这条</Text></>}
          </Pressable></View>;
          return row;
        }}
        contentContainerStyle={[styles.content, { paddingTop: bottomInset, paddingBottom: topInset }]}
        // inverted 列表的 footer 在视觉顶部
        ListFooterComponent={hasOlder ? (
          <Pressable style={styles.older} onPress={onLoadOlder}>
            <Text style={styles.olderText}>加载更早的消息</Text>
          </Pressable>
        ) : undefined}
      />
      </BottomPull>
      {watchThrows && !imageOpen && <MiBoFileCatch watchThrows={watchThrows} working={working} targets={targets}
        topInset={topInset} bottomInset={bottomInset} />}
    </View>
  );
});

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  list: { flex: 1 },
  // inverted 会整体翻转内容容器：paddingTop 落在视觉底部，让最后一条能滚到输入卡上方
  content: { paddingHorizontal: chatInset },
  // 行与气泡按内容定高，不参与弹性分配（行内 ScrollView 的老坑）
  row: { flexGrow: 0, flexShrink: 0, paddingBottom: space.s3, gap: 4 },
  retryChip: { alignSelf:'flex-end', maxWidth:'94%', marginTop:4, flexDirection:'row', alignItems:'center',
    gap:6, paddingHorizontal:12, minHeight:36, paddingVertical:6, borderRadius:16, backgroundColor:colors.successSoft },
  retryReason: { flexShrink:1, color:colors.textSecondary, fontSize:fontSize.sm },
  retryAction: { color:colors.accent, fontSize:fontSize.sm, fontWeight:'600' },
  readReceipt: { alignSelf: 'flex-end', color: colors.textMuted, fontSize: fontSize.xxs },
  identity: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  name: { color: colors.textSecondary, fontSize: fontSize.caption },
  topicLink: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: space.s1 },
  topic: { color: colors.textMuted, fontSize: fontSize.caption, flexShrink: 1 },
  attachments: { alignSelf: 'flex-end', alignItems: 'flex-end', gap: 4 },
  attachment: { color: colors.textSecondary, fontSize: fontSize.caption },
  photoLayer: { position:'absolute', backgroundColor:colors.surfaceAlt, borderRadius:radius.lg },
  morePhotos: { position:'absolute', right:5, backgroundColor:'rgba(16,16,20,0.74)', borderRadius:15,
    minWidth:34, height:30, paddingHorizontal:8, alignItems:'center', justifyContent:'center' },
  moreText: { color:'#fff', fontSize:13, fontWeight:'600' },
  collapsePhotos: { color:colors.textSecondary, fontSize:13, paddingVertical:8 },
  photo: { alignSelf: 'flex-start', maxWidth: '100%', gap: 4 },
  outgoingPhoto: { alignSelf: 'flex-end' },
  sentImage: { width: 120, height: 120, borderRadius: radius.lg, backgroundColor: colors.surfaceAlt },
  previewBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.9)', alignItems: 'center', justifyContent: 'center' },
  previewImage: { width: '100%', height: '80%' },
  bubble: {
    flexGrow: 0, flexShrink: 0, maxWidth: '88%', gap: 4,
    borderRadius: MIBO_BUBBLE_RADIUS, paddingVertical: 10, paddingHorizontal: 16,
  },
  userBubble: { alignSelf: 'flex-end', backgroundColor: colors.miboUserBubbleBg },
  replyBubble: { alignSelf: 'flex-start', backgroundColor: colors.miboReplyBubbleBg },
  deliveryCard: { alignSelf: 'flex-start', maxWidth: '100%', minWidth: 96, paddingHorizontal: space.s3, paddingVertical: space.s2, borderRadius: radius.lg, backgroundColor: colors.surfaceAlt },
  delivery: { textAlign:'left', color: colors.textPrimary, fontSize: fontSize.body, fontWeight:'600' },
  deliveryMeta: { textAlign:'left', color: colors.textMuted, fontSize: fontSize.caption },
  issue: { color: colors.fail, fontSize: fontSize.caption },
  replyActions: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  copyAction: { width: 26, height: 26, borderRadius: radius.lg, alignItems: 'center', justifyContent: 'center' },
  quoted: { backgroundColor: colors.chatInset, borderRadius: radius.lg, padding: space.s2, marginBottom: 3 },
  quotedText: { fontSize: fontSize.sm, color: colors.textPrimary },
  hasReaction: { marginTop: -REACTION_OFFSET },
  transparentBubble: { backgroundColor: 'transparent' },
  reactionBadge: { position: 'absolute', top: REACTION_OFFSET, width: REACTION_SIZE, height: REACTION_SIZE, zIndex: 1,
    borderRadius: radius.full, alignItems: 'center', justifyContent: 'center' },
  userBubbleBadge: { left: REACTION_OFFSET, backgroundColor: colors.miboReplyBubbleBg },
  assistantBubbleBadge: { right: REACTION_OFFSET, backgroundColor: colors.miboUserBubbleBg },
  reactionGlyph: { width: REACTION_SIZE, height: REACTION_SIZE, fontSize: 17, lineHeight: REACTION_SIZE,
    includeFontPadding: false, textAlign: 'center', textAlignVertical: 'center' },
  older: { alignSelf: 'center', paddingVertical: space.s3 },
  olderText: { color: colors.accent, fontSize: fontSize.caption },
});
