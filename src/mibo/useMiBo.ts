import { RemoteRoute, savedRemote, forgetRemote } from './remote-route';
import { usePaperClient } from './paper/native-store';
import type {TypedVoiceInput} from './live-direct';
import { useTransientNotice } from '../components/useTransientNotice';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import * as Network from 'expo-network';
import type { NetworkState } from 'expo-network';
import { AppState, Platform } from 'react-native';
import { notificationRestoreTarget } from './notification-restore';
import MiBoLinkNative from '../../modules/mibo-link';
import { loadMiBoLinks, removeMiBoLink, setActiveMiBoLink } from './credential-store';
import type { MiBoBook, MiBoCredential } from './credential-store';
import { MiBoError, MiBoLink } from './link';
import { ChatOutbox, withPendingChatMessages } from './chat-outbox';
import { hasReadReceipt, newestFirst, READ_RECEIPT_MS, sendArgs } from './chat-args';
import { attachmentFormat, base64Bytes, checkAttachmentCount, checkAttachmentSize } from './attachments';
import type { PickedFile } from './pick';
import * as Crypto from 'expo-crypto';
import type { WatchThrows } from './pet-throw';
import * as SecureStore from 'expo-secure-store';
import { bindMobilePet, mobilePetKey, registerMobilePet } from './mobile-pet';
import type { MiBoStatus, MiBoHostRecovery, MintBotQuote, MintBotView } from './types';

/**
 * 界面上要区分的态：没配过 / 正在连 / 连上了 / 连不上 / 主机缺模型 / 配对被解除。
 * `revoked` 单独拎出来：凭证被主机撤掉后重连再多次也是 401，得告诉用户去重新配对。
 */
export type MiBoPhase = 'unpaired' | 'connecting' | 'connected' | 'offline' | 'needs-model' | 'revoked';

const HISTORY_LIMIT = 80;

/** 网络状态签名：只在这两样变了的时候才动连接，避免监听器因无关字段反复回调。 */
function networkSignature(state: NetworkState): string {
  return `${state.type ?? 'UNKNOWN'}:${state.isConnected !== false}`;
}

/** 主机返回 401：凭证已不在它那儿（`mibo-link.ts:318-328` 的「请先配对 / 设备配对已解除」）。 */
function isRevoked(reason: unknown): boolean {
  return reason instanceof MiBoError && reason.status === 401;
}

/**
 * 主机换了证书。
 *
 * 原生侧 pin 的是配对时那张叶证书（`pinnedTrustManager` 抛「MiBo 证书指纹与配对信息不符」），
 * 服务端重装/重置数据目录/换 IP 都会重签，握手必失败——重连再多次也没用，只能重新配对。
 */
function isCertificateChanged(reason: unknown): boolean {
  const text = reason instanceof Error ? reason.message : String(reason);
  return /证书指纹|CertificateException|SSLHandshake/i.test(text);
}

/** 连不上时给一句人话（原生抛的是 OkHttp/SSL 的英文消息）。 */
function offlineReason(reason: unknown): string {
  const text = reason instanceof Error ? reason.message : String(reason);
  if (isCertificateChanged(reason)) return '主机的证书已更换，请重新扫码配对。';
  if (/Unable to resolve host|nodename nor servname/i.test(text)) return '找不到主机地址，可能换了网络。';
  if (/Failed to connect|ECONNREFUSED|Connection refused/i.test(text)) return '主机没有在监听，检查 MiBo 服务是否在运行。';
  if (/timeout|timed out|SocketTimeout/i.test(text)) return '连接主机超时。';
  return text;
}

/**
 * 一台 MiBo 主机的连接、视图与动作。
 *
 * MiBo 不是流式：`view` 返回全量状态，`mintbot:changed` 只通知「变了」。
 * 所以这里每次事件都重拉 `view`，与桌面 MiBo 窗口同构（`MintBot.tsx` 的 `refresh`）。
 *
 * 视图按 `instanceId` 分格缓存：换主机不串内容，离线时也留着给用户看——
 * 主机只在当前网络可达时才连得上（配的是局域网地址，换到蜂窝就一定连不上），
 * 连不上时界面照常显示这份缓存，只把发送关掉。
 */
export function useMiBo() {
  const [book, setBook] = useState<MiBoBook>({ links: [], activeInstanceId: null });
  const [hostStatus, setHostStatus] = useState<MiBoStatus>();
  const [phase, setPhase] = useState<MiBoPhase>('unpaired');
  const [views, setViews] = useState<Record<string, MintBotView>>({});
  const [error, setError] = useState('');
  const [recovery,setRecovery]=useState<{link:MiBoLink;status:MiBoHostRecovery}>();
  const [restartPending,setRestartPending]=useState<MiBoLink>();
  const restartRef=useRef<MiBoLink|undefined>(undefined);
  /** 动作（发送 / 打断）失败的原因：就地在输入卡上方显示，与连接诊断的 `error` 分开。 */
  const [actionError, setActionError] = useTransientNotice();
  /** 每次 `view` 成功更新就 +1：任务/设置页靠它重拉（`view.sequence` 不会因任务变化而变）。 */
  const [memoryRevision, setMemoryRevision] = useState(0);
  const [connectionRevision, setConnectionRevision] = useState(0);
  const [revision, setRevision] = useState(0);
  /** 主机记的未读数（`unread` = replyCount − 它持久化的 repliesRead）；本地推算在重启后必错。 */
  const [unreadCount, setUnreadCount] = useState(0);
  /** `view` 的历史条数上限；「加载更早」就是把它加大后重拉（桌面窗口同款）。 */
  const limitRef = useRef(HISTORY_LIMIT);
  const linkRef = useRef<MiBoLink | undefined>(undefined);
  const active: MiBoCredential | undefined = useMemo(
    () => book.links.find((item) => item.instanceId === book.activeInstanceId) ?? book.links[0],
    [book],
  );
  /** 事件回调与异步结果里要读最新值，用 ref 避开闭包陈旧。 */
  const activeRef = useRef(active);
  activeRef.current = active;
  const view = active ? views[active.instanceId] : undefined;
  // Switching away from a host must not destroy the original text/ID on a lost receipt.
  // Each pairing gets at most its current generation, with no persistence to disk.
  const [outboxes] = useState(() => new Map<string,{ generation?: string; pairedAt?: number; deviceId?: string; box: ChatOutbox }>());
  const outbox = useMemo(() => {
    if (!active) return new ChatOutbox();
    const old = outboxes.get(active.instanceId);
    if (old && old.generation === view?.generation && old.pairedAt === active.pairedAt && old.deviceId === active.deviceId) return old.box;
    const box = new ChatOutbox();
    outboxes.set(active.instanceId, {generation:view?.generation, pairedAt:active.pairedAt, deviceId:active.deviceId, box});
    return box;
  }, [outboxes, active, view?.generation]);
  const outgoing = useSyncExternalStore(outbox.subscribe, outbox.snapshot);
  const currentOutbox = useRef(outbox);
  currentOutbox.current = outbox;
  const sending = outgoing.some(row => row.status === 'pending');
  const viewRef = useRef<MintBotView | undefined>(undefined);
  viewRef.current = view;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;

  // Cached history stays readable offline; activity belongs to a snapshot received on the live event connection.
  const eventEpoch = useRef<object | null>(null);
  const [liveSnapshot, setLiveSnapshot] = useState<MintBotView>();
  const [receiptState, setReceiptState] = useState<{ box: ChatOutbox; ids: ReadonlySet<string> }>();
  const readReceiptIds = receiptState?.box === outbox ? receiptState.ids : undefined;
  const receiptTimers = useMemo(() => new Map<string, ReturnType<typeof setTimeout>>(), [outbox]);
  useEffect(() => () => {
    for (const timer of receiptTimers.values()) clearTimeout(timer);
    receiptTimers.clear();
    setReceiptState(current => current?.box === outbox ? undefined : current);
  }, [outbox, receiptTimers]);
  useEffect(() => {
    if (!view || view !== liveSnapshot || phase !== 'connected' || !readReceiptIds?.size) return;
    for (const message of view.messages) {
      if (!hasReadReceipt(message, readReceiptIds) || !message.requestId || receiptTimers.has(message.requestId)) continue;
      const id = message.requestId;
      receiptTimers.set(id, setTimeout(() => {
        receiptTimers.delete(id);
        setReceiptState(current => {
          if (current?.box !== outbox) return current;
          const ids = new Set(current.ids);
          ids.delete(id);
          return { box: outbox, ids };
        });
      }, READ_RECEIPT_MS));
    }
  }, [view, liveSnapshot, phase, readReceiptIds, receiptTimers, outbox]);

  const pullView = useCallback(async () => {
    const epoch = eventEpoch.current;
    const link = linkRef.current;
    const id = activeRef.current?.instanceId;
    if (!link || !id) return;
    try {
      const [next, unread] = await Promise.all([
        link.rpc<MintBotView>('view', [limitRef.current,true]),
        // 未读以主机为准；它挂了也不能拖垮 view，所以单独兜底
        link.rpc<number>('unread').catch(() => undefined),
      ]);
      // 换主机期间回来的旧结果直接丢：它属于另一台主机。
      if (linkRef.current !== link) return;
      if (typeof unread === 'number') setUnreadCount(Math.max(0, unread));
      if (viewRef.current?.generation === next.generation)
        currentOutbox.current.reconcile(new Set(next.messages.flatMap(m => m.role === 'user' && m.requestId ? [m.requestId] : [])));
      setViews((prev) => ({ ...prev, [id]: next }));
      if (epoch !== null && epoch === eventEpoch.current) setLiveSnapshot(next);
      setRevision((value) => value + 1);
      setError('');
    } catch (reason) {
      if (linkRef.current !== link) return;
      if (isRevoked(reason) || isCertificateChanged(reason)) {
        // 两种都是「这台主机的凭证不能再用」：停止重连，只留重新配对这条路
        setPhase('revoked');
        setError(isCertificateChanged(reason) ? '主机的证书已更换，请重新扫码配对。' : offlineReason(reason));
        link.suspend();
        return;
      }
      setError(offlineReason(reason));
    }
  }, []);

  /**
   * 重拉 `view`，并发合并成「一次在跑 + 一次排队」。
   *
   * 主机重连会补发它保留的全部事件（`/events?after=N` 回放 id > N 的行，最多约 512 条），
   * 逐条重拉就是几百个并发请求——事件只通知「变了」，一次重拉就够。
   */
  const refreshState = useRef({ running: false, queued: false });
  const refreshView = useCallback(async () => {
    if (refreshState.current.running) { refreshState.current.queued = true; return; }
    refreshState.current.running = true;
    try {
      do {
        refreshState.current.queued = false;
        await pullView();
      } while (refreshState.current.queued);
    } finally { refreshState.current.running = false; }
  }, [pullView]);

  const statusSequence = useRef(0);
  const refreshStatus = useCallback(async (foreground=false) => {
    const link = linkRef.current;
    if (!link) return;
    const sequence = ++statusSequence.current;
    try {
      const epoch = eventEpoch.current;
      const status = await link.status(foreground).catch(reason => {
        // A failed HTTP read does not imply that the event stream closed.
        // Confirm once on the same live connection, without replaying any operation.
        if (foreground || phaseRef.current === 'offline' || !epoch || eventEpoch.current !== epoch || linkRef.current !== link ||
            statusSequence.current !== sequence || isRevoked(reason) || isCertificateChanged(reason) ||
            reason instanceof MiBoError) throw reason;
        return link.status();
      });
      if (linkRef.current !== link || sequence !== statusSequence.current) return;
      if(!link.matchesInstance(status.instanceId))throw new MiBoError("MiBo 主机身份已变化。");
      setHostStatus(status);
      setPhase(status.state === 'connected' ? 'connected' : 'needs-model');
    } catch (reason) {
      if (linkRef.current !== link || sequence !== statusSequence.current) return;
      // 凭证已失效或主机换了证书：重连再多次也没用，停掉排程，只留「重新配对」这条路。
      if (isRevoked(reason) || isCertificateChanged(reason)) {
        setPhase('revoked');
        setError(isCertificateChanged(reason) ? '主机的证书已更换，请重新扫码配对。' : offlineReason(reason));
        link.suspend();
        return;
      }
      setPhase('offline');
      // 离线也要给原因：原来只显示「离线」，用户无从判断是没网、IP 变了还是服务没起来
      setError(offlineReason(reason));
    }
  }, []);

  /** 重新读凭证本：配对/切换/移除之后调用，让界面跟上磁盘。 */
  const reload = useCallback(async () => {
    const next = await loadMiBoLinks();
    setBook(previous => ({
      ...next,
      // Adding a different host must not rebuild the active socket just because SecureStore returned cloned objects.
      links: next.links.map(link => previous.links.find(old => old.instanceId === link.instanceId &&
        old.deviceId === link.deviceId && old.url === link.url && old.credential === link.credential &&
        old.fingerprint === link.fingerprint && old.pairedAt === link.pairedAt) ?? link),
    }));
    return next;
  }, []);

  // 冷启动必须读一次凭证本：否则重启后永远停在「还没有连接 MiBo」，只有本次会话里刚配过对才连得上。
  useEffect(() => { void reload(); }, [reload]);

  useEffect(() => {
    if (Platform.OS !== 'android' || !book.links.length) return;
    let alive = true;
    let inFlight = false;
    async function restore() {
      if (inFlight || AppState.currentState !== 'active') return;
      inFlight = true;
      try {
        const status = await MiBoLinkNative.backgroundNotificationsState();
        const target = notificationRestoreTarget(status, book.links);
        if (alive && target && AppState.currentState === 'active') {
          const profile=await savedRemote(target);
          if(alive && AppState.currentState==='active')
            await MiBoLinkNative.restoreBackgroundNotifications(target.url,target.instanceId,target.credential,target.fingerprint,profile,target.deviceId);
        }
      } catch {
        // The saved switch is retained. Native reports “暂未连接”; a later foreground entry can retry.
      } finally { inFlight = false; }
    }
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void restore(); });
    void restore();
    return () => { alive = false; subscription.remove(); };
  }, [book.links]);

  const switchTo = useCallback(async (instanceId: string) => {
    setBook(await setActiveMiBoLink(instanceId));
  }, []);

  const remove = useCallback(async (instanceId: string) => {
    if (Platform.OS === 'android') await MiBoLinkNative.disableBackgroundNotifications(instanceId);
    const removed=(await loadMiBoLinks()).links.find(row=>row.instanceId===instanceId);
    setBook(await removeMiBoLink(instanceId));
    if(removed)await forgetRemote(removed).catch(()=>setError('已移除配对，远程配置清理失败。'));
    outboxes.delete(instanceId);
    setViews((prev) => {
      const next = { ...prev };
      delete next[instanceId];
      return next;
    });
  }, [outboxes]);

  useEffect(() => {
    setHostStatus(undefined);
    eventEpoch.current = null;
    setLiveSnapshot(undefined);
    if (!active) { setPhase('unpaired'); linkRef.current = undefined; return; }
    const link = new MiBoLink(active, Platform.OS==='android' ? new RemoteRoute(active) : undefined);
    linkRef.current = link;
    // 换主机要把「加载更早」攒下的条数收回去：上一台的历史深度不该带到这一台
    limitRef.current = HISTORY_LIMIT;
    // 未读随主机切换重取；发送队列已按配对和对话隔离
    setUnreadCount(0);
    setPhase('connecting');
    const stop = link.subscribeEvents({
      onEvent: (event) => {
        // 设备事件也会改变 /status 中当前凭证的权限。
        if (linkRef.current === link && (event.channel === 'mintbot:devices-changed' || event.channel === 'mintbot:settings-changed')) void refreshStatus();
        if (linkRef.current === link && event.channel === 'memory:changed') setMemoryRevision(value => value + 1);
        if (linkRef.current === link && event.channel === 'mintbot:settings-changed') setConnectionRevision(value => value + 1);
        if (event.channel === 'mintbot:changed' || event.channel === 'mintbot:tasks-changed'
          || event.channel === 'mintbot:companion-changed' || event.channel === 'mintbot:settings-changed'
          || event.channel === 'mintbot:devices-changed' || event.channel === 'memory:changed') void refreshView();
      },
      // 重连后一律重拉：事件日志只留约 512 条，游标断档时靠增量补不回来。
      onState: (open) => {
        if (linkRef.current !== link) return;
        // 凭证已失效时别被后来的断线回调打回「连不上」：那条提示会丢掉「重新配对」这个动作。
        eventEpoch.current = open ? {} : null;
        setLiveSnapshot(undefined);
        if (!open) { ++statusSequence.current; if (phaseRef.current !== 'revoked') setPhase('offline'); return; }
        setConnectionRevision(value => value + 1);
        void refreshStatus();
        void refreshView();
      },
      onFailure: (message) => setError(message),
    });
    void refreshStatus();
    void refreshView();

    // 网络变了就重连：切 Wi-Fi / 蜂窝 / 断网时旧连接必然已经不可信。
    // 完全断网时只停重连排程（空转只会反复等到超时），恢复时立刻接上。
    let signature: string | undefined;
    const apply = (state: NetworkState) => {
      const next = networkSignature(state);
      if (next === signature) return;
      const first = signature === undefined;
      signature = next;
      if (state.isConnected === false) { ++statusSequence.current; eventEpoch.current = null; setLiveSnapshot(undefined); link.suspend(); if (phaseRef.current !== 'revoked') setPhase('offline'); }
      else if (!first && phaseRef.current !== 'revoked') link.retryNow();
    };
    const subscription = Network.addNetworkStateListener(apply);
    void Network.getNetworkStateAsync().then(apply).catch(() => { /* 读不到就按有网处理，连接失败会自己退避 */ });

    const foreground=AppState.addEventListener('change',state=>{
      if(state==='active' && linkRef.current===link && phaseRef.current!=='revoked'){
        link.resumeRemote();
        if(phaseRef.current==='offline'||phaseRef.current==='connecting')link.retryNow();
        void refreshStatus(true);
      }
    });
    return () => { foreground.remove(); subscription.remove(); stop(); linkRef.current = undefined; };
  }, [active, refreshStatus, refreshView]);

  const retry = useCallback(() => {
    linkRef.current?.retryNow();
    void refreshStatus();
    void refreshView();
  }, [refreshStatus, refreshView]);

  useEffect(()=>{
    const link=linkRef.current;
    setRecovery(undefined);
    if(!link||phase!=='offline')return;
    let disposed=false,timer:ReturnType<typeof setTimeout>|undefined;
    async function poll(){
      try {
        const status=await link!.recoveryStatus();
        if(disposed || linkRef.current!==link)return;
        setRecovery({link:link!,status});
        // A healthy socket may never emit a second open event after an HTTP timeout.
        // Only an authenticated status read can restore the UI, not the guard alone.
        if(status.workerState==='ready' && eventEpoch.current && phaseRef.current==='offline')
          await refreshStatus();
      }catch{if(!disposed&&linkRef.current===link)setRecovery(undefined);}
      finally {if(!disposed)timer=setTimeout(()=>void poll(),3000);}
    }
    void poll();
    return ()=>{disposed=true;clearTimeout(timer);};
  },[active,phase,refreshStatus]);

  const restartService=useCallback(async ()=>{
    const link=linkRef.current;
    if(!link||restartRef.current===link||phaseRef.current!=='offline')return;
    restartRef.current=link;setRestartPending(link);
    try {
      const status=await link.recoveryStatus();
      if(linkRef.current!==link||!status.canRestart)throw new Error('当前主机暂时无法重启 MiBo 服务');
      const ready=await link.restartService();
      if(linkRef.current!==link)return;
      setHostStatus(ready);setRecovery(undefined);
      setPhase(ready.state==='connected'?'connected':'needs-model');
      setError('');
      link.retryNow();
      void refreshStatus();void refreshView();
    }catch(reason){
      if(linkRef.current===link){
        setError(reason instanceof Error?reason.message:String(reason));
        void refreshStatus();
      }
    }finally{
      if(restartRef.current===link){restartRef.current=undefined;setRestartPending(undefined);}
    }
  },[refreshStatus,refreshView]);

  /** 加载更早的消息：主机的 `view(limit)` 没有上限，桌面窗口也是每次 +80 重拉。 */
  const loadOlder = useCallback(async () => {
    limitRef.current += HISTORY_LIMIT;
    await refreshView();
  }, [refreshView]);

  const delivery = useCallback((link: MiBoLink) => async (args: [Record<string,unknown>]) => {
    // Queued while another RPC was pending: never reroute to a replacement host/history.
    const current=()=>linkRef.current===link && currentOutbox.current===outbox && phaseRef.current==='connected';
    if (!current()) throw Error('未连接原对话');
    try {
      return await link.deliverChat(args,()=>current() &&
        outbox.snapshot().some(row=>row.id===args[0].requestId && row.status==='pending'));
    }
    finally { if (linkRef.current === link) void refreshView(); }
  }, [outbox,refreshView]);

  const send = useCallback(async (text: string, options: { replyQuote?: MintBotQuote; replyToNotice?: string; onQueued?: () => void; onAccepted?: (input:TypedVoiceInput)=>void } = {}): Promise<boolean> => {
    const current = viewRef.current, link = linkRef.current;
    if (!current || currentOutbox.current !== outbox || !active || !link?.matchesInstance(active.instanceId) || phaseRef.current !== 'connected') return false;
    if (current.supportsContinuousChat !== true && outbox.snapshot().some(r => r.status === 'pending')) return false;
    const attachments = outbox.available(current.draftAttachments);
    if (!text.trim() && !attachments.length) return false;
    const id = Crypto.randomUUID();
    const args = sendArgs(current, text, { replyToRef: options.replyQuote?.ref, replyToNotice: options.replyToNotice, attachmentIds: attachments.map(a => a.id), requestId:id });
    const deliver=delivery(link);
    const result = outbox.enqueue({id, text:text.trim(), attachments, args, timestamp:Date.now(), quote:options.replyQuote}, async pending=>{
      const ack=await deliver(pending);
      if((ack==='accepted'||ack==='recorded')&&!attachments.length&&text.trim()&&linkRef.current===link&&currentOutbox.current===outbox)
        options.onAccepted?.({generation:current.generation,requestId:id,text:text.trim()});
      return ack;
    });
    setReceiptState(prior => ({ box: outbox, ids: new Set(prior?.box === outbox ? prior.ids : []).add(id) }));
    options.onQueued?.();
    setActionError('');
    return result;
  }, [outbox,active,delivery]);

  const pendingReactions = useRef(new Set<string>());
  const setUserReaction = useCallback(async (ref: string, emoji: string | null): Promise<boolean> => {
    const current = viewRef.current;
    const link = linkRef.current;
    const instance = activeRef.current?.instanceId;
    if (!current?.supportsUserReactions || !instance || !link?.matchesInstance(instance) || phaseRef.current !== 'connected') return false;
    if (!current.messages.some(message => message.ref === ref && message.role === 'assistant')) return false;
    const generation = current.generation;
    const stillHere = () => linkRef.current === link && viewRef.current?.generation === generation;
    const key = JSON.stringify([instance, generation, ref]);
    if (pendingReactions.current.has(key)) return false;
    pendingReactions.current.add(key);
    try {
      if (!await link.rpc<boolean>('set-user-reaction', [{ generation, ref, emoji }])) throw new Error('未能保存表情回应。');
      if (stillHere()) void refreshView();
      return true;
    } catch (reason) {
      if (stillHere()) setActionError(reason instanceof Error ? reason.message : '未能保存表情回应。');
      return false;
    } finally { pendingReactions.current.delete(key); }
  }, [refreshView, setActionError]);

  const retrySend = useCallback((id: string) => {
    const link = linkRef.current;
    if (link && currentOutbox.current === outbox && phaseRef.current === 'connected')
      void outbox.retry(id, delivery(link));
  }, [outbox,delivery]);

  const stopReply = useCallback(async (): Promise<void> => {
    const turnId = viewRef.current?.turnId;
    if (!linkRef.current || !turnId || viewRef.current?.supportsContinuousChat === true) return;
    try {
      await linkRef.current.rpc('stop-reply', [turnId]);
      setActionError('');
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason));
    }
  }, []);

  /** 上传选中的附件：本地先按桌面口径拦格式/大小/数量，再交给主机（主机也会校验，但错误回来得慢）。 */
  const addAttachments = useCallback(async (files: PickedFile[]): Promise<boolean> => {
    const link = linkRef.current;
    if (!link || !files.length) return false;
    try {
      checkAttachmentCount((viewRef.current?.draftAttachments.length ?? 0) + files.length);
      for (const file of files) if (!file.pastedText) checkAttachmentSize(base64Bytes(file.data), attachmentFormat(file.name, file.type, file.kind));
      // 4MB 的 base64 在慢 Wi-Fi 下会超过默认 12 秒
      await link.rpc('add-attachments', [files.map((file) => ({ name: file.name, type: file.type, data: file.data, ...(file.pastedText ? { pastedText: true } : {}) }))], 60_000);
      await refreshView();
      setActionError('');
      return true;
    } catch (reason) {
      setActionError(reason instanceof Error ? reason.message : String(reason));
      return false;
    }
  }, [refreshView]);

  const removeAttachment = useCallback(async (id: string): Promise<void> => {
    try { await linkRef.current?.rpc('remove-attachment', [id]); await refreshView(); }
    catch (reason) { setActionError(reason instanceof Error ? reason.message : String(reason)); }
  }, [refreshView]);

  /** 草稿附件的缩略图（主机按 id 返回 data URL；不是图片就没有）。 */
  const attachmentImage = useCallback((id: string) => linkRef.current?.rpc<string | undefined>('attachment-image', [id]), []);

  /** 优先流式下载交付原件；旧主机可回退到内联文本。 */
  const openDelivery = useCallback((id: string) => linkRef.current?.openDelivery(id), []);

  /** 已读回执：桌面端要求「窗口可见且滚到底」才发，手机端由调用方在 MiBo 页可见时调用。 */
  const markRead = useCallback(async (): Promise<void> => {
    const current = viewRef.current;
    if (!linkRef.current || !activeRef.current || !current?.replyCount || phaseRef.current !== 'connected') return;
    try {
      const ok = await linkRef.current.rpc<boolean>('mark-read', [{ generation: current.generation, replyCount: current.replyCount }]);
      // 主机只在真的记下已读时返回 true（generation 对不上或回复数超出它显示过的就不记）
      if (ok) setUnreadCount(0);
    } catch { /* 已读失败不影响使用 */ }
  }, []);

  // 乐观消息（新 → 旧）+ 主机消息（新 → 旧）：占位的 ref 带 `pending:` 前缀，列表据此认出来
  const platformMessages=phase==='connected' && view===liveSnapshot ? view?.platformMessages : undefined;
  const optimisticMessages = useMemo(
    () => withPendingChatMessages(newestFirst([...(view?.messages??[]),...(platformMessages??[])].sort((a,b)=>a.timestamp-b.timestamp).slice(-(platformMessages ? view?.chatDisplayLimit??Infinity : Infinity))), outgoing),
    [view?.messages, view?.chatDisplayLimit, platformMessages, outgoing],
  );

  // Never advertise cached history. Rotate the subscription on every socket epoch or chat reset.
  const liveEpoch = phase === 'connected' && view && view === liveSnapshot ? eventEpoch.current : null;
  const chatGeneration = view?.generation;
  const watchThrows = useMemo<WatchThrows | undefined>(() => {
    if (!active || !liveEpoch || !chatGeneration || Platform.OS !== 'android') return;
    return (receive, play) => {
      const link = linkRef.current;
      const valid = () => linkRef.current === link && activeRef.current === active && eventEpoch.current === liveEpoch &&
        viewRef.current?.generation === chatGeneration && phaseRef.current === 'connected';
      if (!link || !valid()) return;
      const subscription = Crypto.randomUUID();
      const stop = link.watchThrows(chatGeneration, subscription, fileId => { if (valid()) receive(fileId); });
      let closed = false, unregister: (() => void) | undefined;
      if (play && stop) void SecureStore.getItemAsync(mobilePetKey(active.deviceId)).then(enabled => {
        if (enabled !== '1' || closed || !valid()) return;
        unregister = registerMobilePet(active.instanceId, plan => valid() && !closed ? play(plan) : Promise.resolve(false));
        const bound = bindMobilePet(active.instanceId);
        if (bound && hostStatus?.instanceId === active.instanceId && hostStatus.mobilePetProtocol === 2)
          return link.enablePet(chatGeneration, subscription, bound);
      }).catch(() => {});
      return () => { closed = true; unregister?.(); stop?.(); };
    };
  }, [active, liveEpoch, chatGeneration, hostStatus?.instanceId, hostStatus?.mobilePetProtocol]);

  const papers=usePaperClient(active,linkRef,phase,view?.generation,view?.paperVersion===1,view?.paperChange);
  return {
    papers,
    watchThrows,
    recovery:phase==='offline'&&recovery?.link===linkRef.current?recovery?.status:undefined,
    restartingService:!!restartPending&&restartPending===linkRef.current,restartService,
    phase, view, error, actionError, sending, hostStatus: (phase === 'connected' || phase === 'needs-model') && hostStatus?.instanceId === active?.instanceId ? hostStatus : undefined, links: book.links, active,
    hasPluginView: (phase === 'connected' || phase === 'needs-model') && !!view && view === liveSnapshot && hostStatus?.instanceId===active?.instanceId,
    hasLiveView: phase === 'connected' && !!view && view === liveSnapshot,
    messages: optimisticMessages, outgoing, retrySend,
    readReceiptIds: phase === 'connected' && view === liveSnapshot ? readReceiptIds : undefined, attachments: outbox.available(view?.draftAttachments ?? []),
    busy: !!view?.busy || sending,
    /** 只有主机真的连上（且有模型）才允许发消息 */
    canSend: phase === 'connected',
    /** 底部 tab 的未读角标（主机给的数，重启后仍然准确） */
    unread: unreadCount,
    /** 任务/设置页据此重拉（view.sequence 不会因任务变化而变） */
    revision, connectionRevision, memoryRevision,
    reload, switchTo, remove, retry, refreshView, loadOlder, send, stopReply, markRead, setUserReaction,
    addAttachments, removeAttachment, attachmentImage, openDelivery,
    rpc: useCallback(<T,>(method: string, args: unknown[] = []) => linkRef.current?.rpc<T>(method, args), []),
    // Pin write-only channel credentials to this specific pairing, even on a re-pair of the same instance.
    rpcForPairing: useCallback((pairing: MiBoCredential, method: string, args: unknown[] = [], timeoutMs?:number) =>
      activeRef.current === pairing && linkRef.current?.matchesPairing(pairing)
        ? linkRef.current.rpc<unknown>(method, args, timeoutMs) : undefined, []),
    rpcForHost: useCallback(<T,>(instanceId: string|undefined, method: string, args: unknown[] = [], timeoutMs?:number) =>
      instanceId&&activeRef.current?.instanceId===instanceId&&linkRef.current?.matchesInstance(instanceId)===true
        ? linkRef.current.rpc<T>(method,args,timeoutMs) : undefined, []),
  };
}
