import { liveGlass } from '../components/LensBackdrop';
import { GlassProbe, ProbeImage } from '../components/GlassProbe';
import type {TypedVoiceInput} from '../mibo/live-direct';
import { MiBoHelp } from './MiBoHosts';
import { ScanLine } from 'lucide-react-native';
import { Button } from '../components/Button';
import { uiCopy } from '../components/ui-copy';
import * as Clipboard from 'expo-clipboard';
import type { ConnectionTarget } from '../mibo/host-connections';
import type { MintBotChatMessage, MintBotQuote } from '../mibo/types';
import { useTransientNotice } from '../components/useTransientNotice';
import { dictationComposer } from '../voice/dictation-send';
import { useDictationSelection } from '../voice/use-dictation-selection';
import { singleFlight } from '../mibo/delivery-card';
import { MiBoLiveCall } from "../mibo/MiBoLiveCall";
import { memo, type ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { BlurTargetView } from 'expo-blur';
import { AmbientBackground } from '../components/AmbientBackground';
import { ChatJumpButton } from '../components/ChatJumpButton';
import { ChevronIcon, Icon, MiBoTodosIcon, TasksIcon } from '../components/icons';
import { FloatingHeader, Header, HeaderAction, HEADER_HEIGHT, HEADER_ICON_SIZE, HEADER_ACTION_ICON_SIZE } from '../components/Header';
import { ActivityIndicator, Animated, Keyboard, AppState, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, View, type ViewInstance } from 'react-native';
import { Text } from '../components/Typography';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ReactionPicker, UserMessageMenu, type MessageMenuPoint } from '../components/MiBoMessageActions';
import { longPaste } from '../mibo/long-paste';
import { PackageButton, usePackages } from "./MiBoPackageHost";
import { MiBoComposer } from '../components/MiBoComposer';
import { MarkdownView } from '../components/markdown/MarkdownView';
import type { useMiBo } from '../mibo/useMiBo';
import type { MiBoPhase } from '../mibo/useMiBo';
import { pickFiles, pickImages } from '../mibo/pick';
import { MiBoHtmlPreview } from '../components/MiBoHtmlPreview';
import { deliveryKind, readDeliveryHtml, readDeliveryText, saveDelivery, previewWithViewer, exportDelivery } from '../mibo/delivery';
import { cancelRecording, discardRecording, startRecording, stopRecording, transcribeRecording } from '../voice/voice-input';
import type { VoicePhase } from '../voice/voice-input';
import type { Dispatch, SetStateAction } from 'react';
import { loadVoiceKey } from '../security/voice-key-store';
import { ChatViewport, chatImePlane, useChatDock } from '../hooks/useChatDock';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { tabBarHeight } from '../theme/layout';
import { chatInset, darkColors, fontSize, radius, space } from '../theme/tokens';
import { MistNeutralScope, useTheme, useThemedStyles } from '../theme/theme-context';
import { MiBoChat, type MiBoChatActions } from './MiBoChat';
import { useChatVoiceCards } from '../mibo/useChatVoiceCards';
import { useMiBoPanel } from './useMiBoPanel';
import { MiBoTasks } from './MiBoTasks';
import { MiBoTodos } from './MiBoTodos';
import { MiBoPaperModal } from './MiBoPaper';
import type { MiBoTaskDetail } from './MiBoTasks';

const noReadReceipts = new Set<string>();

type Segment = 'chat' | 'tasks' | 'todos';

// 保留倒置列表的原生滚动位置。退到后台的第一帧先解绑抛接，之后不再投递新消息或触发贴底。
const Transcript = memo(function Transcript({ children }: { active: boolean; children: ReactNode }) {
  return children;
}, (previous, next) => !previous.active && !next.active);

/** 主机没连上时给用户的话：只说「现在不能发」，原因留在下面那句里。 */

const NOTICES: Partial<Record<MiBoPhase, string>> = {
  connecting: '正在连接 MiBo 主机…',
  offline: '未连接 MiBo 主机，无法发送',
  'needs-model': 'MiBo 还没有可用模型，无法发送',
  revoked: '这台手机已从主机移除，无法发送',
};

// A retry can alternate between connecting and offline. Only a new foreground
// interval, a different pairing or leaving both states starts a fresh wait.
function useConnectionNoticeReady(waiting: boolean, host?: string, device?: string) {
  const [elapsed, setElapsed] = useState(false);
  useLayoutEffect(() => {
    setElapsed(false);
    if (!waiting) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let foreground = false;
    const update = (state: typeof AppState.currentState) => {
      const active = state === 'active';
      if (foreground === active) return;
      foreground = active;
      clearTimeout(timer);
      setElapsed(false);
      if (active) timer = setTimeout(() => {
        if (foreground && AppState.currentState === 'active') setElapsed(true);
      }, 10_000);
    };
    const subscription = AppState.addEventListener('change', update);
    update(AppState.currentState);
    return () => {
      foreground = false;
      clearTimeout(timer);
      subscription.remove();
    };
  }, [waiting, host, device]);
  return waiting && elapsed;
}

type MiBoScreenProps = {
  mibo: ReturnType<typeof useMiBo>;
  /** 去扫码（MiBo 码只带电脑地址，连接信息由电脑确认后下发） */
  onScan: () => void;
  pcConnected: boolean;
  hasPc: boolean;
  onProjects: () => void;
  /** 底部切换栏占的高度，列表要留出等量内边距 */
  bottomInset: number;
  onOpenSettings?: () => void;
  onOpenMiBoSettings?: () => void;
  onOpenChannel?: (target: ConnectionTarget) => void;
  coveredBySettings?: boolean;
  /** 注册「MiBo 内部先自己处理返回」：任务详情开着时，返回键先关详情而不是把整个 tab 切走 */
  registerBack?: (handler: (() => boolean) | null) => void;
  /** 别的 App 分享进来的文字：追加到草稿 */
  sharedText?: { text: string; nonce: number };
  paperChatRequest?: number;
  /** 草稿放在 App：扫码等全屏流程也不会丢掉。 */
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

function MiBoScreenBody({ mibo, onScan, pcConnected, hasPc, onProjects, bottomInset = tabBarHeight, onOpenSettings, onOpenMiBoSettings, onOpenChannel, coveredBySettings, registerBack, paperChatRequest, sharedText, draft, onDraftChange, onSharedTextConsumed }: MiBoScreenProps) {
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  const insets = useSafeAreaInsets();
  const { viewportProps, floaterBottom, floatingHeight, floatingProps } = useChatDock(bottomInset);
  const { colors } = useTheme();
  /** 输入卡与顶部条的玻璃模糊目标（Android 必须显式给，见 ChatScreen） */
  const blurTarget = useRef<ViewInstance>(null);
  const chatActions = useRef<MiBoChatActions>(null);
  const [segment, setSegment] = useState<Segment>('chat');
  const page = useMiBoPanel(segment==='tasks'||segment==='todos'?segment:undefined, 'corner');
  const pluginOpen = usePackages().active;
  const chatActive = segment === 'chat' && !page.displayed && !coveredBySettings && !pluginOpen;
  const [olderViewFor, setOlderViewFor] = useState<string>();
  const instanceId = mibo.active?.instanceId;
  const reconnecting = mibo.phase === 'connecting' || mibo.phase === 'offline';
  const connectionNoticeReady = useConnectionNoticeReady(
    reconnecting && !coveredBySettings && !pluginOpen, instanceId, mibo.active?.deviceId,
  );
  const phoneRpc=useCallback(<T,>(method:string,args:unknown[]=[],timeoutMs?:number)=>mibo.rpcForHost<T>(instanceId,method,args,timeoutMs),[instanceId,mibo.rpcForHost]);
  const voiceCardsRpc = useCallback(<T,>(method: string, args?: unknown[]) =>
    chatActive ? phoneRpc<T>(method, args) : undefined, [chatActive, phoneRpc]);
  const cards = useChatVoiceCards(voiceCardsRpc, instanceId, mibo.view?.generation, mibo.revision);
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
  /** 正在看的交付文件（图片 / HTML / 文本）；其余类型用系统只读查看器 */
  const [preview, setPreview] = useState<{ name: string; uri?: string; id?:string; html?: string; text?: string; truncated?: boolean }>();
  const [deliveryNotice, setDeliveryNotice] = useTransientNotice();
  const [voice, setVoice] = useState<VoicePhase>('idle');
  const [voiceError, setVoiceError] = useTransientNotice();
  const [attachmentNotice, setAttachmentNotice] = useTransientNotice();
  const pageRef = useRef(page.displayed);
  pageRef.current = page.displayed;
  const dictationOwner=JSON.stringify([instanceId,mibo.active?.deviceId,mibo.view?.generation,segment,!!coveredBySettings]);
  const latest=useRef({owner:dictationOwner,mibo,draft,quoted,setDraft});
  latest.current={owner:dictationOwner,mibo,draft,quoted,setDraft};
  const typedSink=useRef<((input:TypedVoiceInput)=>void)|null>(null);
  const [pastePreview, setPastePreview] = useState<{owner:string; value:string; remaining:string}>();
  const pendingPaste = useRef(false);
  const uploadingPaste = pastePreview?.owner === dictationOwner;
  const editDraft = (value:string) => {
    const {owner, draft:before, mibo:host, setDraft:update} = latest.current;
    const paste = host.canSend && !pendingPaste.current ? longPaste(before,value) : undefined;
    // Retain the unmodified draft until the host has accepted the attachment.
    latest.current.draft = value;
    update(value);
    if (!paste) return;
    pendingPaste.current = true;
    setPastePreview({owner, value, remaining:paste.remaining});
    void host.addAttachments([paste.file]).then(saved => {
      if (!saved || latest.current.owner !== owner || latest.current.draft !== value) return;
      latest.current.draft = paste.remaining;
      update(current => current === value ? paste.remaining : current);
    }).finally(() => {
      pendingPaste.current = false;
      setPastePreview(undefined);
    });
  };
  const sendDraft=(text:string)=>{
    if(pendingPaste.current)return;
    const {owner,mibo:host,quoted:quote,setDraft:update}=latest.current;
    if(!host.canSend || (host.view?.supportsContinuousChat !== true && host.sending))return;
    void host.send(text,{replyQuote:quote?.preview,replyToNotice:quote?.noticeId,onAccepted:input=>{if(latest.current.owner===owner)typedSink.current?.(input);},onQueued:()=>{
      if(latest.current.owner!==owner)return;
      if(latest.current.draft===text)latest.current.draft='';
      if(latest.current.quoted===quote)latest.current.quoted=undefined;
      update(current=>current===text?'':current);
      setQuoted(current=>current===quote?undefined:current);
    }});
  };
  const voiceSelection = useDictationSelection(dictationOwner);
  const [dictation]=useState(()=>dictationComposer({
    owner:()=>latest.current.owner,
    begin:()=>voiceSelection.begin(latest.current.draft),
    start:async()=>{if(!(await loadVoiceKey()))throw Error('还没有配置语音识别密钥，去设置里填一个');await startRecording();},
    stop:stopRecording,cancel:cancelRecording,transcribe:transcribeRecording,discard:discardRecording,
    error:setVoiceError,phase:setVoice,
    append:text=>{const current=latest.current.draft;const merged=voiceSelection.insert(current,text);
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
  const surfaceEpoch = useRef(0);
  useLayoutEffect(() => () => {
    // Activity 保留内容和滚动位置，不保留挂在原生窗口上的弹层。
    ++surfaceEpoch.current;
    setPreview(undefined);
    setUserMenu(undefined);
    setReactionDraft(undefined);
    setDeliveryNotice('');
  }, [setDeliveryNotice]);
  const fetchOnce = useRef(singleFlight<{name:string;uri:string}>()).current;
  const actionOnce = useRef(singleFlight<void>()).current;
  const loadGenerated = useCallback(async (id: string) => {
    const source = activeScope.current;
    if (!source) throw new Error('主机未连接');
    const file = await mibo.openDelivery(id);
    if (!file || source.instanceId !== activeScope.current?.instanceId ||
        source.credential !== activeScope.current?.credential) throw new Error('主机已切换');
    return saveDelivery(file);
  }, [mibo.openDelivery]);
  const openDelivery = useCallback((id: string, save = false) => {
    if (!scope) return;
    const key = JSON.stringify([scope.instanceId,scope.deviceId,scope.pairedAt,id]);
    const epoch = surfaceEpoch.current;
    const stillHere = () => surfaceEpoch.current === epoch &&
      activeScope.current?.instanceId === scope.instanceId && activeScope.current?.credential === scope.credential;
    return actionOnce(key + (save ? ':save' : `:preview:${epoch}`), async () => {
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
          if (await exportDelivery(uri,name) && stillHere() && Platform.OS === 'android')
            setDeliveryNotice(Number(Platform.Version) >= 29 ? '已保存到下载目录' : '文件已保存');
          return;
        }
        switch (deliveryKind(name)) {
          case 'image': setPreview({name,uri,id}); break;
          case 'html': {
            const html = await readDeliveryHtml(uri);
            if (stillHere()) setPreview({name,id,html});
            break;
          }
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
  const [jump,setJump]=useState<{id:string;item:string}>();
  useEffect(() => { setJump(undefined); }, [instanceId, mibo.active?.deviceId, mibo.view?.extensions?.notes]);
  const [taskDetail, setTaskDetail] = useState<MiBoTaskDetail>();
  const detailRef = useRef(taskDetail);
  detailRef.current = taskDetail;
  // Retained tabs can still be inside tasks or todos when a paper opens chat.
  useLayoutEffect(() => {
    if (!paperChatRequest) return;
    setTaskDetail(undefined);
    setTopicJump(undefined);
    setJump(undefined);
    setSegment('chat');
  }, [paperChatRequest]);
  const openPage = useCallback((next: Exclude<Segment, 'chat'>, topicId?: string) => {
    Keyboard.dismiss();
    setTopicJump(topicId);
    setTaskDetail(undefined);
    setSegment(next);
  }, []);
  const goBack = useCallback(() => {
    if (detailRef.current) { setTaskDetail(undefined); return true; }
    if (!pageRef.current) return false;
    Keyboard.dismiss();
    setTopicJump(undefined);
    setSegment('chat');
    return true;
  }, []);

  useLayoutEffect(() => {
    registerBack?.(() => {
      if (userMenuRef.current) { setUserMenu(undefined); return true; }
      if (reactionTargetRef.current) { setReactionDraft(undefined); return true; }
      return goBack();
    });
    return () => registerBack?.(null);
  }, [registerBack, goBack]);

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
    if (!chatActive || mibo.phase !== 'connected' || !instanceId || olderViewFor === instanceId) return;
    void mibo.markRead();
  }, [chatActive, instanceId, olderViewFor, mibo.phase, mibo.view?.replyCount, mibo.markRead]);

  // 草稿在 App 中，稳定列表的操作引用，避免每次输入都重新渲染历史消息。
  const supportsMessageReply = mibo.view?.supportsMessageReply === true;
  const startQuote = useCallback((message: MintBotChatMessage) => {
    const ref = supportsMessageReply ? message.ref : undefined;
    if (message.ref.startsWith('pending:') || (!ref && !message.noticeId)) return;
    const excerpt = message.text || message.attachments || message.attachedFileNames?.join('、')
      || message.files?.map(file => file.path.split(/[/\\]/).at(-1)).join('、')
      || (message.imageCount ? '[图片]' : '[附件]');
    const text = excerpt.slice(0, 2000);
    const preview = ref ? { ref, role: message.role, text, ...(excerpt.length > 2000 ? { truncated:true as const } : {}) } : undefined;
    setQuoted({ preview, noticeId: ref ? undefined : message.noticeId, text, scope: quoteScope });
  }, [quoteScope, supportsMessageReply]);
  const replyTo = mibo.canSend ? startQuote : undefined;
  const saveSentImage = useCallback(async (data: string) => {
    const header = /^data:image\/(png|jpe?g|webp|gif|heic|heif|avif|bmp);base64,/i.exec(data);
    if (!header) { setDeliveryNotice('无法保存这张图片'); return; }
    const epoch = surfaceEpoch.current;
    const name = 'MiBo-' + Date.now() + '.' + header[1].toLowerCase();
    try {
      const uri = await saveDelivery({name, base64:data.slice(header[0].length)});
      if (surfaceEpoch.current !== epoch) return;
      if (await exportDelivery(uri,name) && surfaceEpoch.current === epoch && Platform.OS === 'android')
        setDeliveryNotice(Number(Platform.Version) >= 29 ? '已保存到下载目录' : '图片已保存');
    } catch {
      if (surfaceEpoch.current === epoch) setDeliveryNotice('图片保存失败');
    }
  }, [setDeliveryNotice]);
  const saveFromChat = useCallback((id: string) => { void openDelivery(id, true); }, [openDelivery]);
  const openTopic = useCallback((topicId: string) => openPage('tasks', topicId), [openPage]);

  if (mibo.phase === 'unpaired') {
    return (
      <View style={[commonStyles.fill, { paddingTop: insets.top }]}>
        <Header chatTint title="MiBo" onOpenSettings={onOpenSettings} />
        <ScrollView contentContainerStyle={[styles.state, { paddingBottom: bottomInset + space.s4 }]}>
          <View style={{flexDirection:'row',alignItems:'center',justifyContent:'center'}}>
            <Text style={styles.stateTitle}>连接我的 MiBo</Text>
            <MiBoHelp title="连接我的 MiBo" detail={pcConnected
            ? '电脑已连接。在电脑的「设置 → MiBo → 主机与设备」打开「手机扫码连接」，扫码后在电脑上允许，即可进入个人对话。'
            : hasPc ? '先在「项目」里连上已接入 MiBo 的电脑，再回这里扫 MiBo 码。'
            : '和电脑连同一局域网。先扫电脑「工具箱 → 连接手机」的码，核对六位数字。配对后回到这里，再扫 MiBo 码进入个人对话。'}/>
          </View>
          <Button leading={pcConnected || !hasPc ? <ScanLine size={19} color={colors.textInverse}/> : undefined} label={pcConnected ? '扫 MiBo 码' : hasPc ? '选择已配对的电脑' : '先扫码配对电脑'}
            onPress={!pcConnected && hasPc ? onProjects : onScan} />
          <Button secondary label="接续电脑项目" onPress={onProjects} />
        </ScrollView>
      </View>
    );
  }

  // Temporary feedback must not take ownership of retry/pairing actions.
  const pickAttachment = (picker: typeof pickFiles) => {
    const owner = latest.current.owner;
    setAttachmentNotice('');
    void picker().then((files) => {
      if (owner === latest.current.owner && files.length) return latest.current.mibo.addAttachments(files);
    }).catch((reason: unknown) => {
      if (owner === latest.current.owner) setAttachmentNotice(uiCopy(reason instanceof Error ? reason.message : '未能读取附件'));
    });
  };
  const temporaryNotice = voiceError || attachmentNotice || deliveryNotice || mibo.actionError;
  const recoveryNotice=mibo.recovery?.workerState==='stopped'?'MiBo 服务未运行':
    mibo.recovery?.workerState==='failed'?'MiBo 服务未能启动':
    mibo.recovery?.workerState==='starting'?'MiBo 正在启动':undefined;
  const notice = temporaryNotice || (reconnecting && !connectionNoticeReady
    ? undefined : recoveryNotice || (NOTICES[mibo.phase] ?? mibo.view?.inputError));
  const action = temporaryNotice ? undefined
    : mibo.phase === 'offline' && mibo.recovery?.canRestart && onOpenMiBoSettings
      ? {label:'打开主机设置',onPress:onOpenMiBoSettings}
    : mibo.phase === 'offline' ? { label: '重试', onPress: mibo.retry }
    : mibo.phase === 'revoked' ? { label: '重新配对', onPress: onScan }
    : undefined;
  const name = mibo.view?.profile.name ?? 'MiBo';
  // This is a chat-only surface. Keep the scroll mask and glass aligned to its bottom.
  const headerHeight = HEADER_HEIGHT;
  const bodyTop = insets.top + headerHeight;
  // 与项目聊天页同款：键盘弹起时整页收缩，浮在底部的输入卡跟着上移（否则被输入法盖住）；
  // 消息区包在 BlurTargetView 里，顶部标题条与输入卡的玻璃才有东西可模糊。
  return (
    <ChatViewport {...viewportProps}>
    <View style={commonStyles.fill}>
      <BlurTargetView ref={blurTarget} style={[StyleSheet.absoluteFill, styles.blurTarget]}>
        {/* Android 的模糊目标要自带一份环境底（玻璃模糊的是这层内容，不是 App 根那层） */}
        {Platform.OS === 'android' && <AmbientBackground />}
        <Animated.View style={[commonStyles.fill, page.underlay]} pointerEvents={chatActive ? 'auto' : 'none'}
          accessibilityElementsHidden={!chatActive} importantForAccessibility={chatActive ? 'auto' : 'no-hide-descendants'}>
          {chatImePlane('transcript', <>
            <Transcript key={quoteScope} active={chatActive}>
              {mibo.view ? (
                <MiBoChat actionsRef={chatActions} key={quoteScope} messages={mibo.messages} outgoing={mibo.outgoing} onRetry={mibo.canSend ? mibo.retrySend : undefined} voiceCards={cards} name={name} appearance={mibo.view?.profile.style}
                  generatingImage={mibo.hasLiveView ? mibo.view.generatingImage : undefined}
                  loadGenerated={mibo.hasLiveView ? loadGenerated : undefined}
                  working={mibo.hasLiveView && !!mibo.view?.busy}
                  watchThrows={chatActive && !preview && !reactionTarget && !userMenuMessage ? mibo.watchThrows : undefined}
                  bottomInset={floatingHeight + floaterBottom} topInset={bodyTop}
                  onOpenChannel={onOpenChannel} onAwayFromBottomChange={chatActive ? onAwayFromBottomChange : undefined}
                  readReceiptIds={coveredBySettings ? noReadReceipts : (mibo.readReceiptIds ?? noReadReceipts)} hasOlder={mibo.view.hasOlder || !!(mibo.hasLiveView && mibo.view.hasOlderPlatformMessages)} onLoadOlder={mibo.loadOlder}
                  rpc={mibo.rpc} onReply={replyTo} onUserMenu={openUserMenu}
                  supportsMessageReply={supportsMessageReply}
                  onReact={mibo.canSend && mibo.view?.supportsUserReactions ? openReaction : undefined}
                  onOpenDelivery={openDelivery} onSaveDelivery={saveFromChat} onSaveImage={saveSentImage}
                  onOpenTopic={openTopic} />
              ) : (
                <View style={[commonStyles.center, styles.empty]}>
                  {mibo.phase === 'connecting'
                    ? <ActivityIndicator color={colors.textSecondary} />
                    : <Text style={commonStyles.muted}>还没有聊天记录</Text>}
                </View>
              )}
            </Transcript>
          </>)}
        </Animated.View>
        {page.displayed && (
          <Animated.View style={[StyleSheet.absoluteFill, { top: bodyTop, bottom: bottomInset }, page.panel]}
            pointerEvents={segment === 'chat' ? 'none' : 'auto'} accessibilityElementsHidden={segment === 'chat'}
            importantForAccessibility={segment === 'chat' ? 'no-hide-descendants' : 'auto'}>
            {page.displayed === 'tasks' && !!notice && <MiBoNotice text={notice} action={action} />}
            {/* key 绑主机：换主机后两页不会自己重拉；revision 是「view 更新过几次」，任务变化也推动它 */}
            {page.displayed === 'tasks' && (
              <MiBoTasks key={mibo.active?.instanceId} rpc={mibo.rpc} revision={mibo.revision} initialTopicId={topicJump}
                onTopicOpened={() => setTopicJump(undefined)}
                active={segment === 'tasks'} detail={taskDetail} onDetailChange={setTaskDetail} />
            )}
            {page.displayed === 'todos' && (
              <MiBoTodos key={instanceId + ':' + mibo.active?.deviceId} rpc={phoneRpc}
                phase={mibo.phase} supported={mibo.view ? mibo.view.supportsTodos === true : undefined}
                papers={mibo.view?.extensions?.notes === false ? undefined : mibo.papers} openNote={(id,item)=>setJump({id,item})}
                revision={mibo.revision} />
            )}
          </Animated.View>
        )}
      </BlurTargetView>
      {jump && segment === 'todos' && mibo.view?.extensions?.notes !== false &&
        <MiBoPaperModal mibo={mibo} section="notes" jump={jump} close={() => setJump(undefined)}
          onChat={draftText => {
            if (draftText) setDraft(before => before ? before + '\n' + draftText : draftText);
            setJump(undefined);
            setSegment('chat');
          }} />}
      <MiBoLiveCall typedSink={typedSink} instanceId={instanceId} key={instanceId+":"+mibo.view?.generation} rpc={phoneRpc} visible={page.showUnderlay}
        canCall={mibo.phase==='connected'} openSettings={onOpenMiBoSettings}
        render={(action, panel) => <FloatingHeader contentHeight={headerHeight} chatTint={segment === 'chat'} topInset={insets.top} blurTarget={blurTarget}
          below={panel && <Animated.View style={page.underlay} pointerEvents={chatActive ? 'box-none' : 'none'}>{panel}</Animated.View>}
          title={page.displayed ? <Animated.View style={{ opacity: page.panel.opacity }}>
            <Text accessibilityRole="header" numberOfLines={1} style={styles.pageTitle}>{page.displayed === 'tasks' ? '任务' : '待办'}</Text>
          </Animated.View> : null}
          left={<>
            <Animated.View style={[styles.chatActions, page.underlay]} pointerEvents={chatActive ? 'auto' : 'none'}
              accessibilityElementsHidden={!chatActive} importantForAccessibility={chatActive ? 'auto' : 'no-hide-descendants'}>
              <HeaderAction label="待办" onPress={() => openPage('todos')}
                chatIcon={color => <MiBoTodosIcon size={HEADER_ACTION_ICON_SIZE + 1} color={color} />} />
              <HeaderAction label="任务" onPress={() => openPage('tasks')}
                chatIcon={color => <TasksIcon size={HEADER_ACTION_ICON_SIZE + 1} color={color} />} />
            </Animated.View>
            {page.displayed && <Animated.View style={[styles.backAction, { opacity: page.panel.opacity }]}>
              <HeaderAction label="返回" onPress={goBack}>
                <ChevronIcon size={HEADER_ICON_SIZE} direction="left" color={colors.textPrimary} />
              </HeaderAction>
            </Animated.View>}
          </>}
          leftSlots={page.displayed ? 1 : 2}
          rightSlots={(page.displayed || !action ? 0 : 1) + (onOpenSettings ? 1 : 0)}
          right={<Animated.View style={[styles.chatActions,page.underlay]} pointerEvents={chatActive ? 'auto' : 'none'}
            accessibilityElementsHidden={!chatActive} importantForAccessibility={chatActive ? 'auto' : 'no-hide-descendants'}>
            {action}
          </Animated.View>}
          onOpenSettings={onOpenSettings} />} />
      {liveGlass && chatActive && !preview && <GlassProbe blurTarget={blurTarget} top={bodyTop} bottom={floatingHeight + floaterBottom} />}
      {/* The button must be outside its own native backdrop target. */}
      {chatImePlane('dock', <>
      {chatActive && !!instanceId && !!mibo.view && olderViewFor === instanceId &&
        <ChatJumpButton align="end" blurTarget={blurTarget} bottom={floatingHeight + floaterBottom + 8}
          onPress={() => chatActions.current?.scrollToBottom()} />}
      {page.showUnderlay && (
        <Animated.View style={[styles.floating, { bottom: floaterBottom }, page.underlay]}
          pointerEvents={chatActive ? 'box-none' : 'none'} accessibilityElementsHidden={!chatActive}
          importantForAccessibility={chatActive ? 'auto' : 'no-hide-descendants'} {...floatingProps}>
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
          <MiBoComposer draft={uploadingPaste && pastePreview?.value === draft ? pastePreview.remaining : draft} busy={!!mibo.view?.busy} supportsContinuousChat={mibo.view?.supportsContinuousChat}
            uploadingPaste={uploadingPaste} sendDisabled={uploadingPaste || !mibo.canSend || (mibo.view?.supportsContinuousChat !== true && mibo.sending)}
            attachments={mibo.attachments}
            onAddImage={() => pickAttachment(pickImages)}
            onAddFile={() => pickAttachment(pickFiles)}
            onRemoveAttachment={(id) => { void mibo.removeAttachment(id); }}
            attachmentImage={(id) => mibo.attachmentImage(id) ?? Promise.resolve(undefined)}
            voice={voice} ownTurnActive={mibo.hasLiveView && !!mibo.view?.turnId} onVoice={() => { void dictation.toggle(); }} blurTarget={blurTarget}
            selection={voiceSelection.selection} onSelectionChange={voiceSelection.onSelectionChange}
            onDraftChange={editDraft}
            // 失败保留在原气泡里重试，不覆盖正在写的新消息。
            onSend={() => {if(!dictation.finishForSend())sendDraft(latest.current.draft);}}
            onStop={() => void mibo.stopReply()} />
        </Animated.View>
      )}
      </>)}
      {userMenuMessage && <UserMessageMenu plugin={userMenuMessage.text.trim()?<PackageButton slot="mibo.message.actions"
        context={{text:userMenuMessage.text,messageRef:userMenuMessage.ref}} onSelect={()=>setUserMenu(undefined)}/>:undefined} point={userMenu?.point} blurTarget={blurTarget} safeTop={insets.top} safeBottom={insets.bottom}
        onClose={() => setUserMenu(undefined)}
        onQuote={replyTo && !userMenuMessage.ref.startsWith('pending:') &&
          (mibo.view?.supportsMessageReply === true || !!userMenuMessage.noticeId) ? () => replyTo(userMenuMessage) : undefined}
        onCopy={userMenuMessage.text.trim() ? () => {
          const epoch = surfaceEpoch.current;
          void Clipboard.setStringAsync(userMenuMessage.text).then(
            () => { if (surfaceEpoch.current === epoch) setDeliveryNotice('已复制'); },
            () => { if (surfaceEpoch.current === epoch) setDeliveryNotice('复制失败'); },
          );
        } : undefined} />}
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
          {!!preview?.uri && <ProbeImage><Image source={{ uri: preview.uri }} style={styles.previewImage} resizeMode="contain" /></ProbeImage>}
          {preview?.html !== undefined && <MiBoHtmlPreview key={preview.id} html={preview.html} />}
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
    </ChatViewport>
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
  pageTitle: { textAlign: 'center', fontWeight: '600', fontSize: fontSize.base, color: colors.textPrimary },
  chatActions: { flexDirection: 'row' },
  backAction: { position: 'absolute', left: 0, top: 0 },
  state: { flexGrow: 1, alignItems: 'center', justifyContent: 'center', padding: space.s6, gap: space.s3 },
  stateTitle: { color: colors.textPrimary, fontSize: fontSize.title, fontWeight: '700' },
  // 模糊目标裁到自己的边界：里面那份环境底是外扩铺的（对齐窗口坐标），不裁会盖到标题条上
  blurTarget: { overflow: 'hidden' },
  empty: { paddingHorizontal: space.s6 },
  // bottom 由 floaterBottom 动态给（键盘弹起时不能再让开底栏）
  floating: { position: 'absolute', left: 0, right: 0 },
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
