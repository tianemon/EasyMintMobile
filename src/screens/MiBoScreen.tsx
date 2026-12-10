import { uiCopy } from '../components/ui-copy';
import * as Clipboard from 'expo-clipboard';
import type { MintBotChatMessage, MintBotQuote } from '../mibo/types';
import { useTransientNotice } from '../components/useTransientNotice';
import { ContentEdgeMask } from '../components/ContentEdgeMask';
import { dictationComposer } from '../voice/dictation-send';
import { singleFlight } from '../mibo/delivery-card';
import { MiBoLiveCall } from "../mibo/MiBoLiveCall";
import { useCallback, useMemo, useEffect, useRef, useState } from 'react';
import { BlurTargetView } from 'expo-blur';
import { AmbientBackground } from '../components/AmbientBackground';
import { Glass } from '../components/Glass';
import { PressableScale } from '../components/PressableScale';
import { ChevronIcon, Icon, MiBoTodosIcon, TasksIcon } from '../components/icons';
import { FloatingHeader, Header, HeaderAction, HEADER_HEIGHT, HEADER_ACTION_ICON_SIZE } from '../components/Header';
import { Alert, ActivityIndicator, AppState, Image, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/Typography';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ReactionPicker, UserMessageMenu, type MessageMenuPoint } from '../components/MiBoMessageActions';
import { MiBoComposer } from '../components/MiBoComposer';
import { MarkdownView } from '../components/markdown/MarkdownView';
import type { useMiBo } from '../mibo/useMiBo';
import type { MiBoPhase } from '../mibo/useMiBo';
import { pickFiles, pickImages } from '../mibo/pick';
import { deliveryKind, readDeliveryText, saveDelivery, previewWithViewer, exportDelivery } from '../mibo/delivery';
import { cancelRecording, discardRecording, startRecording, stopRecording, transcribeRecording } from '../voice/voice-input';
import type { VoicePhase } from '../voice/voice-input';
import type { Dispatch, SetStateAction } from 'react';
import { loadVoiceKey } from '../security/voice-key-store';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { tabBarHeight } from '../theme/layout';
import { chatInset, darkColors, fontSize, radius, space } from '../theme/tokens';
import { MistNeutralScope, useTheme, useThemedStyles } from '../theme/theme-context';
import { miboChatActivity } from '../mibo/chat-outbox';
import { MiBoChat, type MiBoChatActions } from './MiBoChat';
import { useChatVoiceCards } from '../mibo/useChatVoiceCards';
import { MiBoTasks } from './MiBoTasks';
import { MiBoTodos } from './MiBoTodos';
import type { MiBoTaskDetail } from './MiBoTasks';

const noReadReceipts = new Set<string>();

type Segment = 'chat' | 'tasks' | 'todos';

/** 主机没连上时给用户的话：只说「现在不能发」，原因留在下面那句里。 */
/** 草稿末尾是英文/数字时，转写文本前要补一个空格；中文之间不加。 */
function needsSpace(current: string): boolean {
  return /[A-Za-z0-9]$/.test(current);
}

const NOTICES: Partial<Record<MiBoPhase, string>> = {
  connecting: '正在连接 MiBo 主机…',
  offline: '未连接 MiBo 主机，无法发送',
  'needs-model': 'MiBo 还没有可用模型，无法发送',
  revoked: '这台手机已从主机移除，无法发送',
};

type MiBoScreenProps = {
  mibo: ReturnType<typeof useMiBo>;
  /** 去扫码（MiBo 码只带电脑地址，连接信息由电脑确认后下发） */
  onScan: () => void;
  /** 底部切换栏占的高度，列表要留出等量内边距 */
  bottomInset: number;
  onOpenSettings?: () => void;
  onOpenMiBoSettings?: () => void;
  coveredBySettings?: boolean;
  /** 注册「MiBo 内部先自己处理返回」：任务详情开着时，返回键先关详情而不是把整个 tab 切走 */
  registerBack?: (handler: (() => boolean) | null) => void;
  /** 别的 App 分享进来的文字：追加到草稿 */
  sharedText?: { text: string; nonce: number };
  /** 草稿放在 App：切 tab 会卸载本页，状态留着才不会把没发出去的字弄丢 */
  draft: string;
  onDraftChange: Dispatch<SetStateAction<string>>;
  /** 已把分享内容追加进草稿：让 App 清掉，否则重挂时会再追加一遍 */
  onSharedTextConsumed?: () => void;
};

/**
 * MiBo 页。
 *
 * 只有「一台都没配过」才整屏引导；其余情况一律显示已有内容——
 * 主机只在手机当前网络里连得上（配的是局域网地址，出了门就一定连不上），
 * 连不上时聊天记录照常可看，只把发送关掉并在输入卡上方说明。
 */
export function MiBoScreen(props: MiBoScreenProps) {
  return <MistNeutralScope><MiBoScreenBody {...props} /></MistNeutralScope>;
}

function MiBoScreenBody({ mibo, onScan, bottomInset = tabBarHeight, onOpenSettings, onOpenMiBoSettings, coveredBySettings, registerBack, sharedText, draft, onDraftChange, onSharedTextConsumed }: MiBoScreenProps) {
  const activity = useMemo(() => miboChatActivity(mibo.hasLiveView, mibo.view), [mibo.hasLiveView, mibo.view]);
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  const { colors } = useTheme();
  /** 输入卡与顶部条的玻璃模糊目标（Android 必须显式给，见 ChatScreen） */
  const blurTarget = useRef<View>(null);
  const chatActions = useRef<MiBoChatActions>(null);
  const [segment, setSegment] = useState<Segment>('chat');
  const [olderViewFor, setOlderViewFor] = useState<string>();
  const instanceId = mibo.active?.instanceId;
  const phoneRpc=useCallback(<T,>(method:string,args:unknown[]=[])=>mibo.rpcForHost<T>(instanceId,method,args),[instanceId,mibo.rpcForHost]);
  const cards = useChatVoiceCards(phoneRpc, instanceId, mibo.view?.generation, mibo.revision);
  const onAwayFromBottomChange = useCallback((away: boolean) => {
    setOlderViewFor(away ? instanceId : undefined);
  }, [instanceId]);
  const setDraft = onDraftChange;
  /** 引用中的回报（桌面端 `replyTo`）：发送时带 `boundary.replyToNotice`，发出去才清 */
  const quoteScope = JSON.stringify([instanceId, mibo.active?.deviceId, mibo.view?.generation]);
  const [quoteDraft, setQuoted] = useState<{ preview?: MintBotQuote; noticeId?: string; text: string; scope: string }>();
  const quoted = quoteDraft?.scope === quoteScope ? quoteDraft : undefined;
  const [userMenu, setUserMenu] = useState<{ ref: string; requestId?: string; scope: string; point?: MessageMenuPoint }>();
  const userMenuMessage = segment === 'chat' && !coveredBySettings && userMenu?.scope === quoteScope
    ? mibo.messages.find(message => message.role === 'user' &&
      (message.ref === userMenu.ref || (!!userMenu.requestId && message.requestId === userMenu.requestId)))
    : undefined;
  const userMenuRef = useRef(userMenuMessage);
  userMenuRef.current = userMenuMessage;
  useEffect(() => { if (userMenu && !userMenuMessage) setUserMenu(undefined); }, [userMenu, userMenuMessage]);
  const openUserMenu = useCallback((message: MintBotChatMessage, point?: MessageMenuPoint) =>
    setUserMenu({ ref: message.ref, requestId: message.requestId, scope: quoteScope, point }), [quoteScope]);
  const [reactionDraft, setReactionDraft] = useState<{ ref: string; scope: string }>();
  const reactionTarget = segment === 'chat' && !coveredBySettings && mibo.canSend && mibo.view?.supportsUserReactions
    && reactionDraft?.scope === quoteScope
    ? mibo.messages.find(message => message.role === 'assistant' && message.ref === reactionDraft.ref)
    : undefined;
  const openReaction = useCallback((ref: string) => setReactionDraft({ ref, scope: quoteScope }), [quoteScope]);
  const reactionTargetRef = useRef(reactionTarget);
  reactionTargetRef.current = reactionTarget;
  useEffect(() => {
    if (reactionDraft && !reactionTarget) setReactionDraft(undefined);
  }, [reactionDraft, reactionTarget]);
  /** 从聊天里的「↪ 话题」跳到任务面板的哪个主题 */
  const [topicJump, setTopicJump] = useState<string>();
  /** 正在看的交付文件（图片 / 文本）；其余类型用系统只读查看器 */
  const [preview, setPreview] = useState<{ name: string; uri?: string; id?:string; text?: string; truncated?: boolean }>();
  const [deliveryNotice, setDeliveryNotice] = useTransientNotice();
  const [voice, setVoice] = useState<VoicePhase>('idle');
  const [voiceError, setVoiceError] = useTransientNotice();
  const segmentRef = useRef(segment);
  segmentRef.current = segment;
  const dictationOwner=JSON.stringify([instanceId,mibo.active?.deviceId,mibo.view?.generation,segment,!!coveredBySettings]);
  const latest=useRef({owner:dictationOwner,mibo,draft,quoted,setDraft});
  latest.current={owner:dictationOwner,mibo,draft,quoted,setDraft};
  const sendDraft=(text:string)=>{
    const {owner,mibo:host,quoted:quote,setDraft:update}=latest.current;
    if(!host.canSend || (host.view?.supportsContinuousChat !== true && host.sending))return;
    void host.send(text,{replyQuote:quote?.preview,replyToNotice:quote?.noticeId,onQueued:()=>{
      if(latest.current.owner!==owner)return;
      if(latest.current.draft===text)latest.current.draft='';
      if(latest.current.quoted===quote)latest.current.quoted=undefined;
      update(current=>current===text?'':current);
      setQuoted(current=>current===quote?undefined:current);
    }});
  };
  const [dictation]=useState(()=>dictationComposer({
    owner:()=>latest.current.owner,
    start:async()=>{if(!(await loadVoiceKey()))throw Error('还没有配置语音识别密钥，去设置里填一个');await startRecording();},
    stop:stopRecording,cancel:cancelRecording,transcribe:transcribeRecording,discard:discardRecording,
    error:setVoiceError,phase:setVoice,
    append:text=>{const current=latest.current.draft;const merged=current+(needsSpace(current)?' ':'')+text;
      latest.current.draft=merged;latest.current.setDraft(merged);return merged;},
    send:sendDraft,
  }));
  useEffect(()=>{
    const subscription=AppState.addEventListener('change',state=>{if(state!=='active')dictation.cancel();});
    return ()=>{subscription.remove();dictation.cancel();};
  },[dictation,dictationOwner]);
  const scope = mibo.active;
  const activeScope = useRef(scope);
  activeScope.current = scope;
  useEffect(() => { setPreview(undefined); setDeliveryNotice(''); }, [scope?.instanceId, scope?.deviceId, scope?.credential]);
  const fetchOnce = useRef(singleFlight<{name:string;uri:string}>()).current;
  const actionOnce = useRef(singleFlight<void>()).current;
  const openDelivery = useCallback((id: string, save = false) => {
    if (!scope) return;
    const key = JSON.stringify([scope.instanceId,scope.deviceId,scope.pairedAt,id]);
    const stillHere = () => activeScope.current?.instanceId === scope.instanceId && activeScope.current?.credential === scope.credential;
    return actionOnce(key + (save ? ':save' : ':preview'), async () => {
      setDeliveryNotice('');
      try {
        const {name,uri} = await fetchOnce(key, async () => {
          if (!stillHere()) throw new Error('主机已切换');
          const delivery = await mibo.openDelivery(id);
          if (!delivery) throw new Error('未连接 MiBo 主机');
          return {name:delivery.name,uri:await saveDelivery(delivery)};
        });
        if (!stillHere()) return;
        if (save) {
          if (await exportDelivery(uri,name) && Platform.OS === 'android')
            setDeliveryNotice(Number(Platform.Version) >= 29 ? '已保存到下载目录' : '文件已保存');
          return;
        }
        switch (deliveryKind(name)) {
          case 'image': setPreview({name,uri,id}); break;
          case 'text': {
            const excerpt = await readDeliveryText(uri);
            if (stillHere()) setPreview({name,id,...excerpt});
            break;
          }
          default:
            if (!await previewWithViewer(uri,name) && stillHere()) setPreview({name,id,text:'未找到可预览此文件的应用'});
        }
      } catch (reason) {
        if (stillHere()) setDeliveryNotice(reason instanceof Error ? reason.message : String(reason));
      }
    });
  }, [mibo.openDelivery,scope,actionOnce,fetchOnce]);
  /** 任务详情提到这里：返回键要能先关它（MiBoTasks 内部持有的话，App 的返回键看不见） */
  const [taskDetail, setTaskDetail] = useState<MiBoTaskDetail>();
  /** 输入卡是浮在列表上方的：量出实际高度给列表留底部内边距 */
  const [floatingHeight, setFloatingHeight] = useState(0);
  const detailRef = useRef(taskDetail);
  detailRef.current = taskDetail;

  useEffect(() => {
    registerBack?.(() => {
      if (userMenuRef.current) { setUserMenu(undefined); return true; }
      if (reactionTargetRef.current) { setReactionDraft(undefined); return true; }
      if (detailRef.current) { setTaskDetail(undefined); return true; }
      // 任务/设置是整页，系统返回先退回聊天
      if (segmentRef.current !== 'chat') { setSegment('chat'); return true; }
      return false;
    });
    return () => registerBack?.(null);
  }, [registerBack]);

  // 同一条分享只消费一次：重挂时 effect 会再跑，靠 nonce 去重
  const lastShareNonce = useRef(0);
  useEffect(() => {
    if (!sharedText || sharedText.nonce === lastShareNonce.current) return;
    lastShareNonce.current = sharedText.nonce;
    setDraft((current) => (current ? `${current}\n${sharedText.text}` : sharedText.text));
    onSharedTextConsumed?.();
  }, [sharedText, onSharedTextConsumed]);

  // 已读回执：只在聊天段可见时发（桌面端要求窗口可见且滚到底）。
  useEffect(() => {
    if (coveredBySettings || segment !== 'chat' || mibo.phase !== 'connected' || !instanceId || olderViewFor === instanceId) return;
    void mibo.markRead();
  }, [coveredBySettings, instanceId, olderViewFor, segment, mibo.phase, mibo.view?.replyCount, mibo.markRead]);

  if (mibo.phase === 'unpaired') {
    return (
      <View style={[commonStyles.fill, { paddingTop: insets.top }]}>
        <Header chatTint title="MiBo" onOpenSettings={onOpenSettings} />
        <View style={[commonStyles.center, styles.state, { paddingBottom: bottomInset }]}>
          <Text style={styles.stateTitle}>还没有连接 MiBo</Text>
          <Text style={commonStyles.muted}>在电脑的 MiBo 设置里点「手机扫码连接」，扫二维码后在这里确认</Text>
          <Pressable style={styles.primary} onPress={onScan}><Text style={styles.primaryText}>扫码连接</Text></Pressable>
        </View>
      </View>
    );
  }

  // Temporary feedback must not take ownership of retry/pairing actions.
  const temporaryNotice = voiceError || deliveryNotice || mibo.actionError;
  const notice = temporaryNotice || (NOTICES[mibo.phase] ?? mibo.view?.inputError);
  const action = temporaryNotice ? undefined
    : mibo.phase === 'offline' ? { label: '重试', onPress: mibo.retry }
    : mibo.phase === 'revoked' ? { label: '重新配对', onPress: onScan }
    : undefined;
  const name = mibo.view?.profile.name ?? 'MiBo';
  const bodyTop = insets.top + HEADER_HEIGHT;
  /**
   * 底部浮层距屏幕底的距离。
   * 键盘收起时要让开底栏（44）；键盘弹起时不能再让——Android 的 KeyboardAvoidingView 已经把内容收缩到
   * 键盘上方，再留 44 就是输入卡与键盘之间那条空隙；iOS 的 KAV 是 padding 模式，绝对定位的浮层不会动，
   * 得自己抬一个键盘高度。
   */
  // 两平台都取 0：KeyboardAvoidingView 已把内容收缩到键盘上方（iOS 的 padding 同样让内部 fill 容器变矮），
  // 再按键盘高度抬一次会形成「两个键盘高」的间隙。
  const floaterBottom = keyboardHeight > 0 ? 0 : bottomInset;
  const replyTo = mibo.canSend ? (message: MintBotChatMessage) => {
    const ref = mibo.view?.supportsMessageReply === true ? message.ref : undefined;
    if (message.ref.startsWith('pending:') || (!ref && !message.noticeId)) return;
    const excerpt = message.text || message.attachments || message.attachedFileNames?.join('、')
      || message.files?.map(file => file.path.split(/[/\\]/).at(-1)).join('、')
      || (message.imageCount ? '[图片]' : '[附件]');
    const text = excerpt.slice(0, 2000);
    const preview = ref ? { ref, role: message.role, text, ...(excerpt.length > 2000 ? { truncated:true as const } : {}) } : undefined;
    setQuoted({ preview, noticeId: ref ? undefined : message.noticeId, text, scope: quoteScope });
  } : undefined;
  // 与项目聊天页同款：键盘弹起时整页收缩，浮在底部的输入卡跟着上移（否则被输入法盖住）；
  // 消息区包在 BlurTargetView 里，顶部标题条与输入卡的玻璃才有东西可模糊。
  return (
    <KeyboardAvoidingView style={commonStyles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={0}>
    <View style={commonStyles.fill}>
      <BlurTargetView ref={blurTarget} style={[StyleSheet.absoluteFill, styles.blurTarget]}>
        {/* Android 的模糊目标要自带一份环境底（玻璃模糊的是这层内容，不是 App 根那层） */}
        {Platform.OS === 'android' && <AmbientBackground style={{ bottom: -insets.bottom }} />}
        <ContentEdgeMask topInset={segment === 'chat' ? insets.top + HEADER_HEIGHT : 0}
          bottomInset={segment === 'chat' ? floaterBottom : 0}>
          {segment === 'chat' ? (
            mibo.view ? (
              <MiBoChat actionsRef={chatActions} key={quoteScope} messages={mibo.messages} outgoing={mibo.outgoing} onRetry={mibo.canSend ? mibo.retrySend : undefined} voiceCards={cards} name={name} avatarStyle={mibo.view?.profile.style}
                bottomInset={floatingHeight + floaterBottom} topInset={bodyTop}
                onPressAvatar={onOpenMiBoSettings} onAwayFromBottomChange={onAwayFromBottomChange}
                activity={activity} readReceiptIds={coveredBySettings ? noReadReceipts : (mibo.readReceiptIds ?? noReadReceipts)} hasOlder={mibo.view.hasOlder} onLoadOlder={() => { void mibo.loadOlder(); }}
                rpc={mibo.rpc} onReply={replyTo} onUserMenu={openUserMenu}
                supportsMessageReply={mibo.view?.supportsMessageReply === true}
                onReact={mibo.canSend && mibo.view?.supportsUserReactions ? openReaction : undefined}
                onOpenDelivery={(id) => { void openDelivery(id); }} onSaveDelivery={(id) => { void openDelivery(id,true); }}
                onOpenTopic={(topicId) => { setTopicJump(topicId); setSegment('tasks'); }} />
            ) : (
              <View style={[commonStyles.center, styles.empty]}>
                {mibo.phase === 'connecting'
                  ? <ActivityIndicator />
                  : <Text style={commonStyles.muted}>还没有聊天记录</Text>}
              </View>
            )
          ) : (
            <View style={[commonStyles.fill, { paddingTop: bodyTop, paddingBottom: bottomInset }]}>
              {segment === 'tasks' && !!notice && <MiBoNotice text={notice} action={action} />}
              {/* key 绑主机：换主机后两页不会自己重拉；revision 是「view 更新过几次」，任务变化也推动它 */}
              {segment === 'tasks' && (
                <MiBoTasks key={mibo.active?.instanceId} rpc={mibo.rpc} revision={mibo.revision} initialTopicId={topicJump}
                  onTopicOpened={() => setTopicJump(undefined)}
                  detail={taskDetail} onDetailChange={setTaskDetail} />
              )}
              {segment === 'todos' && (
                <MiBoTodos key={instanceId + ':' + mibo.active?.deviceId} rpc={phoneRpc}
                  phase={mibo.phase} supported={mibo.view ? mibo.view.supportsTodos === true : undefined}
                  revision={mibo.revision} />
              )}
            </View>
          )}
        </ContentEdgeMask>
      </BlurTargetView>
      <MiBoLiveCall key={instanceId+":"+mibo.view?.generation} rpc={phoneRpc} visible={segment==='chat'}
        canCall={mibo.phase==='connected'} openSettings={onOpenMiBoSettings} avatarStyle={mibo.view?.profile.style}
        render={(action,panel)=><FloatingHeader chatTint={segment === 'chat'} topInset={insets.top} blurTarget={blurTarget} below={panel}
          title={segment === 'tasks' ? '任务' : segment === 'todos' ? '待办' : undefined}
          onBack={segment !== 'chat' ? () => setSegment('chat') : undefined}
          left={segment === 'chat' ? <>
            <HeaderAction label="待办" onPress={() => setSegment('todos')}
              chatIcon={color => <MiBoTodosIcon size={HEADER_ACTION_ICON_SIZE + 1} color={color} />} />
            <HeaderAction label="任务" onPress={() => { setTopicJump(undefined); setSegment('tasks'); }}
              chatIcon={color => <TasksIcon size={HEADER_ACTION_ICON_SIZE + 1} color={color} />} />
          </> : undefined}
          right={action} onOpenSettings={onOpenSettings} />} />
      {/* The button must be outside its own native backdrop target. */}
      {segment === 'chat' && !!instanceId && !!mibo.view && olderViewFor === instanceId &&
        <PressableScale accessibilityLabel="回到底部" hitSlop={4}
          onPress={() => chatActions.current?.scrollToBottom()}
          style={[styles.jump, { bottom: floatingHeight + floaterBottom + 8 }]}>
          <Glass variant="liquid" blur composerOptics blurTarget={blurTarget} radius={20} intensity={8}
            sheen={false} elevated={false} fill={colors.liquidClearFill} style={styles.jumpGlass}>
            <View style={styles.jumpIcon}><ChevronIcon size={18} direction="down" color={colors.textPrimary} /></View>
          </Glass>
        </PressableScale>}
      {segment === 'chat' && (
        <View style={[styles.floating, { bottom: floaterBottom }]} pointerEvents="box-none"
          onLayout={(event) => setFloatingHeight(event.nativeEvent.layout.height)}>
          {!!quoted && (
            <View style={styles.quoteLane}>
              <View style={styles.quoteRow}>
                <View style={styles.quote}>
                  <Text numberOfLines={1} ellipsizeMode="tail" style={styles.quoteText}>{quoted.text}</Text>
                </View>
                <Pressable accessibilityRole="button" accessibilityLabel="取消引用" hitSlop={6}
                  style={styles.quoteClear} onPress={() => setQuoted(undefined)}>
                  <Icon name="cross" size={12} color={colors.textSecondary} />
                </Pressable>
              </View>
            </View>
          )}
          {!!notice && <MiBoNotice text={notice} action={action} />}
          <MiBoComposer draft={draft} busy={!!mibo.view?.busy} supportsContinuousChat={mibo.view?.supportsContinuousChat}
            sendDisabled={!mibo.canSend || (mibo.view?.supportsContinuousChat !== true && mibo.sending)}
            attachments={mibo.attachments}
            onAddImage={() => { void pickImages().then((files) => mibo.addAttachments(files)); }}
            onAddFile={() => { void pickFiles().then((files) => mibo.addAttachments(files)); }}
            onRemoveAttachment={(id) => { void mibo.removeAttachment(id); }}
            attachmentImage={(id) => mibo.attachmentImage(id) ?? Promise.resolve(undefined)}
            voice={voice} ownTurnActive={mibo.hasLiveView && !!mibo.view?.turnId} onVoice={() => { void dictation.toggle(); }} blurTarget={blurTarget}
            onDraftChange={value=>{latest.current.draft=value;setDraft(value);}}
            // 失败保留在原气泡里重试，不覆盖正在写的新消息。
            onSend={() => {if(!dictation.finishForSend())sendDraft(latest.current.draft);}}
            onStop={() => void mibo.stopReply()} />
        </View>
      )}
      {userMenuMessage && <UserMessageMenu point={userMenu?.point} blurTarget={blurTarget} safeTop={insets.top} safeBottom={insets.bottom}
        onClose={() => setUserMenu(undefined)}
        onQuote={replyTo && !userMenuMessage.ref.startsWith('pending:') &&
          (mibo.view?.supportsMessageReply === true || !!userMenuMessage.noticeId) ? () => replyTo(userMenuMessage) : undefined}
        onCopy={userMenuMessage.text.trim() ? () => { void Clipboard.setStringAsync(userMenuMessage.text)
          .then(() => setDeliveryNotice('已复制')).catch(() => setDeliveryNotice('复制失败')); } : undefined} />}
      {reactionTarget && <ReactionPicker key={quoteScope + ':' + reactionTarget.ref}
        value={'userReaction' in reactionTarget ? reactionTarget.userReaction : undefined} blurTarget={blurTarget}
        onClose={() => setReactionDraft(current => current === reactionDraft ? undefined : current)}
        onChange={emoji => mibo.setUserReaction(reactionTarget.ref, emoji)} />}
      <Modal visible={!!preview} transparent animationType="fade" onRequestClose={() => setPreview(undefined)}>
        <View style={styles.previewBackdrop}>
          <View style={styles.previewHeader}>
            <Text accessibilityRole="header" numberOfLines={1} ellipsizeMode="middle" style={styles.previewTitle}>{preview?.name}</Text>
            {!!preview?.id && <Pressable accessibilityRole="button" accessibilityLabel="保存文件"
              hitSlop={{ top: 12, bottom: 12 }} style={({ pressed }) => [styles.previewAction, pressed && styles.previewActionPressed]}
              onPress={() => void openDelivery(preview.id!, true)}>
              <Text style={styles.previewSave}>保存</Text>
            </Pressable>}
            <Pressable accessibilityRole="button" accessibilityLabel="关闭文件预览"
              hitSlop={{ top: 12, bottom: 12 }} style={({ pressed }) => [styles.previewAction, pressed && styles.previewActionPressed]}
              onPress={() => setPreview(undefined)}>
              <Icon name="cross" size={20} color={darkColors.textSecondary} />
            </Pressable>
          </View>
          {!!preview?.uri && <Image source={{ uri: preview.uri }} style={styles.previewImage} resizeMode="contain" />}
          {preview?.text !== undefined && (
            <ScrollView style={styles.previewScroll} contentContainerStyle={styles.previewContent}>
              {preview.truncated && <Text style={styles.previewLimit}>仅预览前 64 KB，点“保存”可获取完整文件</Text>}
              {preview.name.toLowerCase().endsWith('.md')
                ? <MarkdownView text={preview.text} />
                : <Text style={styles.previewText}>{preview.text}</Text>}
            </ScrollView>
          )}
        </View>
      </Modal>
    </View>
    </KeyboardAvoidingView>
  );
}

/** 状态条：贴在内容上方的一行小字，带一个可选动作。 */
function MiBoNotice({ text, action }: { text: string; action?: { label: string; onPress: () => void } }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.notice}>
      <Text numberOfLines={2} accessibilityLiveRegion="polite" style={styles.noticeText}>{uiCopy(text)}</Text>
      {!!action && <Pressable hitSlop={8} onPress={action.onPress}><Text style={styles.noticeAction}>{action.label}</Text></Pressable>}
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  state: { paddingHorizontal: space.s6, gap: space.s3 },
  stateTitle: { color: colors.textPrimary, fontSize: fontSize.title, fontWeight: '700' },
  primary: { marginTop: space.s3, paddingVertical: 10, paddingHorizontal: space.s4, borderRadius: radius.lg, backgroundColor: colors.accent },
  primaryText: { color: colors.textInverse, fontSize: fontSize.body, fontWeight: '600' },
  // 模糊目标裁到自己的边界：里面那份环境底是外扩铺的（对齐窗口坐标），不裁会盖到标题条上
  blurTarget: { overflow: 'hidden' },
  empty: { paddingHorizontal: space.s6 },
  // bottom 由 floaterBottom 动态给（键盘弹起时不能再让开底栏）
  floating: { position: 'absolute', left: 0, right: 0 },
  jump: { position: 'absolute', right: chatInset, width: 40, height: 40 },
  jumpGlass: { width: 40, height: 40 },
  jumpIcon: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  notice: {
    alignSelf: 'center', maxWidth: '88%',
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: space.s3,
    marginBottom: space.s2,
    paddingVertical: 6, paddingHorizontal: space.s3, borderRadius: radius.full, backgroundColor: colors.surfaceAlt,
  },
  noticeText: { flexShrink: 1, color: colors.textSecondary, fontSize: fontSize.caption },
  noticeAction: { color: colors.accent, fontSize: fontSize.caption, fontWeight: '600' },
  quoteLane: { paddingHorizontal: chatInset, marginBottom: space.s2 },
  quoteRow: { alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: space.s1, maxWidth: '100%' },
  quote: { flexShrink: 1, minWidth: 0, paddingVertical: 6, paddingHorizontal: space.s3,
    borderRadius: radius.lg, backgroundColor: colors.surfaceAlt },
  quoteText: { color: colors.textMuted, fontSize: fontSize.caption },
  quoteClear: { flexShrink: 0, width: 24, height: 24, borderRadius: radius.full,
    alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceAlt },
  previewBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)' },
  previewHeader: { flexDirection: 'row', alignItems: 'center', gap: space.s1, paddingHorizontal: chatInset, paddingTop: space.s12, paddingBottom: space.s3 },
  previewTitle: { flex: 1, minWidth: 0, color: darkColors.textPrimary, fontSize: fontSize.body },
  previewAction: { minWidth: 44, minHeight: 20, alignItems: 'center', justifyContent: 'center' },
  previewActionPressed: { opacity: 0.65 },
  previewSave: { color: colors.accent, fontSize: fontSize.body, fontWeight: '600' },
  previewImage: { flex: 1, width: '100%' },
  previewScroll: { flex: 1 },
  previewContent: { paddingHorizontal: chatInset, paddingBottom: space.s8 },
  previewLimit: { color: darkColors.textSecondary, fontSize: fontSize.sm, marginBottom: 8 },
  previewText: { color: '#fff', fontSize: fontSize.base, lineHeight: 22 },
});
