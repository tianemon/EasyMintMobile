import { DialogHost } from './src/components/DialogHost';
import { showDialog } from './src/components/dialogs';
import { CardSource } from './src/session/project-cards';
import { GenerationSource } from './src/session/generated-images';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Animated, AppState, BackHandler, Keyboard, KeyboardAvoidingView, Platform, StyleSheet } from 'react-native';
import type { ViewInstance } from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { BlurTargetView } from 'expo-blur';
import { AmbientBackground } from './src/components/AmbientBackground';
import { PhoneAvatar, PortraitImage, usePhoneAvatar } from './src/components/MiBoPortrait';
import { AvatarPicker } from './src/components/MiBoPickers';
import { BottomTabs } from './src/components/BottomTabs';
import type { TabKey } from './src/components/BottomTabs';
import { RetainedTabScenes } from './src/components/RetainedTabScenes';
import { useAppMotion, useSettingsMotion } from './src/components/useAppMotion';
import { LoadingView } from './src/components/LoadingView';
import { MobileTypography } from './src/components/Typography';
import type { ComposerProps } from './src/components/Composer';
import { parseAccountUsage } from './src/session/account-usage';
import { projectPromptOptimizer } from './src/session/prompt-optimization';
import { parsePairingUri } from './src/connection/pairing-uri';
import { pairWithPc, RemoteClient } from './src/connection/remote-client';
import { randomId } from './src/security/crypto';
import { loadSelfName, saveSelfName } from './src/security/device-name-store';
import type {
  BackgroundAgent, BackgroundShell, ModelCapabilities, OpenProject, PendingAsk, PermissionMode,
  SessionListItem, SessionSnapshot,
} from './src/protocol/types';
import { MiBoPackageHost } from './src/screens/MiBoPackageHost';
import { BuiltinFeatures, FeatureHubScreen } from './src/screens/CloudAssetsScreen';
import { ChatScreen } from './src/screens/ChatScreen';
import { HomeScreen } from './src/screens/HomeScreen';
import { ProjectsScreen } from './src/screens/ProjectsScreen';
import { ScannerScreen } from './src/screens/ScannerScreen';
import { SessionMenuModal } from './src/screens/SessionMenuModal';
import { SessionsScreen } from './src/screens/SessionsScreen';
import { SettingsScreen, type SettingsSection } from './src/screens/SettingsScreen';
import { MiBoSettings } from './src/screens/MiBoSettings';
import type { ConnectionTarget } from './src/mibo/host-connections';
import { MiBoConnections } from './src/screens/MiBoConnections';
import { tabBarHeight } from './src/theme/layout';
import { ShellOutputSheet } from './src/screens/ShellOutputSheet';
import {
  loadDevices, markDeviceConnected, removeDevice, renameSelf, saveDevice, setActiveDevice,
} from './src/security/credential-store';
import type { StoredDevice } from './src/security/credential-store';
import { endCompacting } from './src/session/compacting';
import { snapshotMessagesWithBuffer } from './src/session/messages';
import type { DisplayMessage } from './src/session/messages';
import { DRAFT_SESSION_ID, EMPTY_RUNTIME } from './src/session/runtime';
import type { PatchRuntime, SessionRuntime } from './src/session/runtime';
import { appendAttachments, pickAttachments } from './src/session/attachments';
import type { AttachmentKind, DraftAttachment } from './src/session/attachments';
import { THINKING_ORDER, resolveThinkingLevel } from './src/session/thinking';
import { useProjectSessionActivity } from './src/session/useProjectSessionActivity';
import { useRemoteEvents } from './src/session/useRemoteEvents';
import type { RemoteEventsStore } from './src/session/useRemoteEvents';
import { useSessionActions } from './src/session/useSessionActions';
import { listRemoteProjects } from './src/session/project-access';
import { pairMiBoFromPc } from './src/mibo/pairing';
import { consumeShare, readSharedImages } from './src/share/share-intent';
import { useMiBo } from './src/mibo/useMiBo';
import { MiBoScreen } from './src/screens/MiBoScreen';
import type { SessionActionsStore } from './src/session/useSessionActions';
import { makeCommonStyles } from './src/theme/commonStyles';
import { ThemeProvider, useTheme, useThemedStyles } from './src/theme/theme-context';
import type { AskAnswer, ComposerControl, ConnectionStatus, ContextUsage, Page } from './src/types';

import { androidStableUpdatesEnabled, useAndroidUpdate } from './src/updates/use-android-update';
import { AndroidUpdateDialog } from './src/updates/AndroidUpdateDialog';

void SplashScreen.preventAutoHideAsync();
SplashScreen.setOptions({ duration: 220, fade: true });

export default function App() {
  return <MobileTypography><ThemeProvider><AppContent /><DialogHost /></ThemeProvider></MobileTypography>;
}

function AppContent() {
  // 主题：偏好读完才渲染（themeReady），否则首帧会先亮后暗闪一下
  const { effectiveMode, ready: themeReady } = useTheme();
  const commonStyles = useThemedStyles(makeCommonStyles);
  const [page, setPage] = useState<Page>('home');
  /** 底部三 tab：项目侧沿用原有页面栈，MiBo 侧是独立的三段页 */
  // 默认落在 MiBo：手机端的主用途就是跟它对话，项目侧是偶尔才进
  const [tab, setTab] = useState<TabKey>('mibo');
  const selectedTab = useRef(tab);
  useLayoutEffect(() => {
    if (selectedTab.current !== tab) Keyboard.dismiss();
    selectedTab.current = tab;
  }, [tab]);
  const [devices, setDevices] = useState<StoredDevice[]>([]);
  /** 本机名字：设置页可改，配对与重连都上报它 */
  const [selfName, setSelfName] = useState('');
  const [activePcId, setActivePcId] = useState<string | null>(null);
  const [client, setClient] = useState<RemoteClient | null>(null);
  const sessionActivity = useProjectSessionActivity(client);
  const [connection, setConnection] = useState<ConnectionStatus>('disconnected');
  const [bootReady, setBootReady] = useState(false);
  // busy 只用于「点下去要等结果」的跳转（项目/会话列表、配对）；首屏不再阻塞：
  // 设备列表立刻渲染，当前设备那一行的圆点自己从「正在连接」走到「已连接」
  const [busy, setBusy] = useState(false);
  /** 点了一台需要重连的设备：连上后自动进它的会话列表 */
  const [pendingPcId, setPendingPcId] = useState<string | null>(null);
  /** 下拉刷新的转圈只由用户手势触发；连接后的自动刷新不共用这个标记，否则一进首页就自己转 */
  const [pulling, setPulling] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [pairCode, setPairCode] = useState('');
  const [error, setError] = useState('');
  const [projects, setProjects] = useState<OpenProject[]>([]);
  const [project, setProject] = useState<OpenProject | null>(null);
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [session, setSession] = useState<SessionListItem | null>(null);
  const viewerId = useRef(`app-${Date.now()}-${Math.random().toString(36).slice(2)}`);
  const viewCapabilityClient = useRef<RemoteClient | null>(null);
  const [viewSupported, setViewSupported] = useState(false);
  const [chatOrigin, setChatOrigin] = useState<'home' | 'sessions'>('home');
  const [draft, setDraft] = useState('');
  const [attachments, setAttachments] = useState<DraftAttachment[]>([]);
  const [models, setModels] = useState<ModelCapabilities | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsSection, setSettingsSection] = useState<SettingsSection | null>(null);
  const [channelTarget, setChannelTarget] = useState<ConnectionTarget>();
  const openChannel = useCallback((target: ConnectionTarget) => {
    Keyboard.dismiss(); setChannelTarget(target); setSettingsSection('connections');
  }, []);
  useEffect(() => { if (settingsSection !== 'connections') setChannelTarget(undefined); }, [settingsSection]);
  // 设置页由用户主动检查，避免同时弹出启动更新提示。
  useAndroidUpdate(bootReady && themeReady && settingsSection === null);
  const [dragWidth, setDragWidth] = useState(0);
  const [bottomNavHeight, setBottomNavHeight] = useState(tabBarHeight);
  const scanReturnPage = useRef<Page | null>(null);
  const openGeneralSettings = useCallback(() => { Keyboard.dismiss(); setSettingsSection('general'); }, []);
  const openMiBoSettings = useCallback(() => { Keyboard.dismiss(); setSettingsSection('mibo'); }, []);
  const openScanner = useCallback(() => { scanReturnPage.current = page; setPage('scanner'); }, [page]);
  const [composerControl, setComposerControl] = useState<ComposerControl>(null);
  const [renameTitle, setRenameTitle] = useState('');
  const shellBlur = useRef<ViewInstance>(null);
  const sessionBackdrop = useRef<ViewInstance>(null);
  const [menuSession, setMenuSession] = useState<SessionListItem | null>(null);
  /** 正在查看输出的后台命令（只存打开时的 id/命令：命令结束后从运行态清单里消失，弹层仍要保留内容） */
  const [viewingShell, setViewingShell] = useState<{ id: string; command: string } | null>(null);
  useEffect(() => {
    viewCapabilityClient.current = null;
    setViewSupported(false);
    if (!client || connection !== 'connected') return;
    let cancelled = false;
    let pending = false;
    const probe = () => {
      if (pending) return;
      pending = true;
      void client.command<ModelCapabilities>('capability.models').then((capabilities) => {
        if (!cancelled) {
          clearInterval(timer);
          if (capabilities.features?.sessionView) { viewCapabilityClient.current = client; setViewSupported(true); }
        }
      }).catch(() => {}).finally(() => { pending = false; });
    };
    const timer = setInterval(probe, 20_000);
    probe();
    return () => { cancelled = true; clearInterval(timer); };
  }, [client, connection]);
  useEffect(() => {
    if (!client || connection !== 'connected' || !viewSupported || viewCapabilityClient.current !== client) return;
    const announce = () => {
      const visible = page === 'chat' && AppState.currentState === 'active' && session?.sessionId && session.sessionId !== DRAFT_SESSION_ID && project?.id;
      void client.command('session.view', visible
        ? { projectId: project.id, sessionId: session.sessionId, data: { viewerId: viewerId.current } }
        : { data: { viewerId: viewerId.current } }).catch(() => {});
    };
    announce();
    const timer = page === 'chat' ? setInterval(announce, 20_000) : undefined;
    const subscription = AppState.addEventListener('change', announce);
    return () => {
      if (timer !== undefined) clearInterval(timer);
      subscription.remove();
      void client.command('session.view', { data: { viewerId: viewerId.current } }).catch(() => {});
    };
  }, [client, connection, viewSupported, page, project?.id, session?.sessionId]);

  // ── 会话级运行态：按会话 id 各存一份（与 PC 的 messagesBySession 同构，见 session/runtime.ts）──
  // 写入一律按**事件自己的会话 id** 落格，显示哪份由当前会话决定 → 串会话在结构上不可能发生。
  const [runtime, setRuntime] = useState<Record<string, SessionRuntime>>({});
  const patchRuntime = useCallback<PatchRuntime>((sessionId, patch) => {
    setRuntime((current) => {
      const base = current[sessionId] ?? EMPTY_RUNTIME;
      const next = typeof patch === 'function' ? patch(base) : patch;
      return { ...current, [sessionId]: { ...base, ...next } };
    });
  }, []);
  /** 新建会话：`session.send` 拿到真实 id 后把草稿格状态迁过去 */
  const migrateRuntime = useCallback((from: string, to: string): void => {
    setRuntime((current) => {
      const moved = current[from];
      if (!moved || from === to) return current;
      const { [from]: _discard, ...rest } = current;
      return { ...rest, [to]: { ...(current[to] ?? EMPTY_RUNTIME), ...moved } };
    });
  }, []);
  /** 后台任务清单是全量的（PC 按订阅过滤后下发），按会话分组写回——只看当前会话会串到别的会话 */
  const syncBackground = useCallback((kind: 'shell' | 'delegation', items: { sessionId?: string }[]): void => {
    setRuntime((current) => {
      const grouped: Record<string, unknown[]> = {};
      for (const item of items) {
        if (!item.sessionId) continue;
        (grouped[item.sessionId] ??= []).push(item);
      }
      const next: Record<string, SessionRuntime> = {};
      for (const [sid, rt] of Object.entries(current)) {
        next[sid] = kind === 'shell'
          ? { ...rt, backgroundShells: (grouped[sid] ?? []) as SessionRuntime['backgroundShells'] }
          : { ...rt, backgroundAgents: (grouped[sid] ?? []) as SessionRuntime['backgroundAgents'] };
      }
      return next;
    });
  }, []);

  /** 输出查看页的实时块订阅（避免把每个 chunk 都写进 React 状态：只有打开的那个查看页在听） */
  const shellChunkListeners = useRef(new Set<(shellId: string, chunk: string) => void>());
  const emitShellChunk = useCallback((shellId: string, chunk: string): void => {
    for (const listener of shellChunkListeners.current) listener(shellId, chunk);
  }, []);
  const subscribeShellChunks = useCallback((listener: (shellId: string, chunk: string) => void): (() => void) => {
    shellChunkListeners.current.add(listener);
    return () => { shellChunkListeners.current.delete(listener); };
  }, []);

  /** 当前设备：整个会话/项目链路仍只服务这一台，设备列表里的其余设备只展示状态 */
  const credential = useMemo(() => devices.find((item) => item.pcId === activePcId) ?? null, [activePcId, devices]);

  /** 当前会话（未创建的新会话用草稿格）——界面读的就是这一份 */
  const cardSource = useMemo<React.ContextType<typeof CardSource>>(() => {
    if (!client || !project || !session || connection !== 'connected' || !models?.features?.projectCards) return null;
    const projectId = project.id, sessionId = session.sessionId;
    return {
      request: data => client.command('session.card', {projectId,sessionId,data}),
      watch: (id,refresh) => client.onEvent((event,envelope) => {
        if (event.channel === 'session:card-changed' && envelope.sessionId === sessionId &&
            (event.data as {uiId?:string})?.uiId === id) refresh();
      }),
    };
  }, [client,connection,project?.id,session?.sessionId,models?.features?.projectCards]);
  const imageSource = useMemo(() => {
    if (!client || !project || !session || connection !== 'connected') return null;
    return (callId: string) => client.command<string[]>('session.generatedImages', {
      projectId: project.id, sessionId: session.sessionId, data: {callId},
    });
  }, [client, connection, project?.id, session?.sessionId]);
  const activeSessionId = session?.sessionId ?? DRAFT_SESSION_ID;
  const active = runtime[activeSessionId] ?? EMPTY_RUNTIME;
  const {
    messages, running, mintStatus, mintIcon, compacting, pendingAsk, backgroundShells, backgroundAgents,
    contextUsage, permission, thinking, thinkingOptions, model,
  } = active;

  // 状态行去重（**每个会话各自**记录上一次的值）：流式期间每帧都会写同一个值，逐帧 setState 会白跑一次整树渲染。
  // 键里带上图标：文案相同但工具换了（「正在处理...」→ 另一个工具的图标）也要更新。
  const mintStatusRef = useRef<Record<string, string>>({});
  const updateMintStatus = useCallback((sessionId: string, value: string, icon?: string) => {
    const key = `${icon ?? ''}|${value}`;
    if ((mintStatusRef.current[sessionId] ?? '') === key) return;
    mintStatusRef.current[sessionId] = key;
    patchRuntime(sessionId, { mintStatus: value, mintIcon: icon ?? '' });
  }, [patchRuntime]);

  const fail = useCallback((value: unknown) => {
    const message = value instanceof Error ? value.message : String(value);
    setError(message);
    showDialog('EasyMint', message);
  }, []);

  useEffect(() => {
    // 只读设备本，不等连接：首帧就是设备列表，连接在后面的 effect 里自己跑
    void loadDevices().then((book) => {
      setDevices(book.devices);
      setActivePcId(book.activePcId);
      // 与设备本同一次提交里落到「连接中」：否则首帧会先画一帧「未连接」再跳成「正在连接」
      if (book.activePcId) setConnection('connecting');
    })
      .catch(fail)
      .finally(() => setBootReady(true));
    // 与设备本并行读，不阻塞首帧
    void loadSelfName().then(setSelfName).catch(() => undefined);
  }, [fail]);

  useEffect(() => {
    if (bootReady && themeReady) void SplashScreen.hideAsync();
  }, [bootReady, themeReady]);

  useEffect(() => {
    if (!credential) { setClient(null); setConnection('disconnected'); return; }
    const next = new RemoteClient(credential);
    setClient(next);
    // 先落到「连接中」：换设备时上一台留下的 connected 会让人以为新设备已就绪，
    // 也会让 pendingPcId 的自动进入提前触发
    setConnection('connecting');
    const off = next.onStatus(setConnection);
    // 电脑端撤销了这台设备：清掉本地凭证并回扫码页。
    // 不清的话 App 会一直认为「已配对」，停在设备列表里无限重连（而且电脑上已经没有这条记录了）。
    const offRevoked = next.onPairingRevoked(() => {
      void (async () => {
        try {
          const book = await removeDevice(credential.pcId);
          setDevices(book.devices);
          setActivePcId(book.activePcId);
          setProject(null);
          setSessions([]);
          // 还有别的电脑就回设备列表，一台都不剩才回扫码页
          setPage(book.activePcId ? 'home' : 'scanner');
          setError('这台电脑上的配对已失效，请重新扫码配对');
        } catch (e) {
          fail(e);
        }
      })();
    });
    // 后台连接：失败不弹窗（电脑关机/不在同一网络都很常见），设备行上的圆点与文案就是结果。
    // 用户点这台设备时会再试一次，那一次失败才需要说话。
    void next.connect().catch(() => undefined);
    return () => { off(); offRevoked(); next.close(); };
  }, [credential]);

  const openingProjectRef = useRef(false);

  const refreshProjects = useCallback(async () => {
    if (!client) return;
    // 开窗 inflight 时 project:open-windows-changed 也会触发本刷新：只更新列表，
    // 不切页、不抢 busy，否则会把正在进入会话页的流程拽回项目列表。
    const opening = openingProjectRef.current;
    try {
      if (!opening) setBusy(true);
      setProjects(await listRemoteProjects(client));
      if (!opening) setPage('projects');
    } catch (e) { fail(e); } finally { if (!opening) setBusy(false); }
  }, [client, fail]);

  const refreshSessions = useCallback(async (selected: OpenProject | null = project) => {
    if (!client || !selected) return;
    try {
      setBusy(true);
      let target = selected;
      // 未打开的项目先让桌面端开窗口；project.open 会等窗口登记完成才返回
      if (!target.open) {
        openingProjectRef.current = true;
        await client.command('project.open', { projectId: target.id });
        target = { ...target, open: true };
        setProjects((prev) => prev.map((item) => (item.id === target.id ? target : item)));
      }
      setSessions(await client.command<SessionListItem[]>('session.list', { projectId: target.id }));
      setProject(target);
      setPage('sessions');
    } catch (e) { fail(e); } finally { openingProjectRef.current = false; setBusy(false); }
  }, [client, fail, project]);

  // 项目 id 走 ref：refreshHomeSessions 的身份要稳定，否则 project 一变、连接 effect 就重跑一次
  const projectIdRef = useRef<string | null>(project?.id ?? null);
  projectIdRef.current = project?.id ?? null;

  /** 拉「当前项目 + 它的会话」。连上之后、设备页下拉刷新都走它；不负责跳页面 */
  const refreshHomeSessions = useCallback(async (revealProjects = false) => {
    if (!client) return;
    try {
      const projects = await listRemoteProjects(client);
      // 首页只拉已打开项目的会话；未打开的从项目列表点进去时会先开窗
      const selected = projects.find((item) => item.id === projectIdRef.current && item.open)
        ?? projects.find((item) => item.open) ?? null;
      setProjects(projects);
      setProject(selected);
      setSessions(selected ? await client.command<SessionListItem[]>('session.list', { projectId: selected.id }) : []);
      // 桌面端没有任何已打开项目时，别把用户丢在空白会话页
      if (revealProjects && !selected) setPage('projects');
    } catch (e) { fail(e); }
  }, [client, fail]);

  /** 会话页下拉刷新：只换列表，不切页面、不弹全屏加载 */
  const reloadSessions = useCallback(async () => {
    if (!client || !project) return;
    try {
      setSessions(await client.command<SessionListItem[]>('session.list', { projectId: project.id }));
    } catch (e) { fail(e); }
  }, [client, fail, project]);

  useEffect(() => {
    if (connection !== 'connected' || !credential) return;
    void refreshHomeSessions(true);
    // 只落盘、不回写 devices：回写会换掉 credential 的引用，连接 effect 会误以为换了设备而重连
    void markDeviceConnected(credential.pcId).catch(() => undefined);
  }, [connection, credential, refreshHomeSessions]);

  const streamMessageIds = useRef<Record<string, string | null>>({});
  /** 会话回合是否仍在跑：状态栏清空时据此回落到「正在处理...」（桌面端信号栈的简化版）。
   *  快照路径在 applySnapshot 里同步，流式回合边界由 useRemoteEvents 维护。 */
  const activeTurn = useRef<Record<string, boolean>>({});
  const applySnapshot = useCallback((sessionId: string, snapshot: SessionSnapshot, duringRequest: unknown[]) => {
    const recovered = snapshotMessagesWithBuffer(snapshot, duringRequest);
    streamMessageIds.current[sessionId] = recovered.messages.find((item) => item.streaming)?.id ?? null;
    const isRunning = recovered.running;
    activeTurn.current[sessionId] = isRunning;
    const available = snapshot.thinking?.available;
    // 与桌面端一致：快照本身不产生状态信号（StatusBar 此时无文本，整条不显示），
    // 下一个事件（tool_progress / 流式帧）才会把状态行带出来。这里只清掉上一个会话的残留。
    updateMintStatus(sessionId, '');
    // 压缩态连同它的超时兜底一起撤掉：只把 runtime 置 false 不够，挂着的定时器还会在 120s 后
    // 补一条「压缩状态异常」的假提示
    endCompacting(sessionId);
    patchRuntime(sessionId, {
      // snapshotMessages 已按列表顺序返回（最新在前）
      messages: recovered.messages,
      running: isRunning,
      // 快照的 status 只有 running/idle，分不出「正在压缩」。这里一律重置为未压缩：
      // 误判成未压缩只是发出去被 PC 拒（有归类好的错误卡），误判成压缩中会把输入卡死。
      compacting: false,
      permission: snapshot.cache?.permissionMode ?? 'standard',
      // 会话真实生效等级优先于缓存：PC 同一会话也是以 session.thinkingLevel 为准（缓存只是上次的期望值，
      // 可能被模型能力裁剪），取不到再回落缓存、再回落 medium
      thinking: snapshot.thinking?.level ?? snapshot.cache?.thinkingLevel ?? 'medium',
      thinkingOptions: available?.length ? THINKING_ORDER.filter((level) => available.includes(level)) : [...THINKING_ORDER],
      model: snapshot.cache?.model ?? '',
      pendingAsk: snapshot.pendingAsks[0] ?? null,
      backgroundShells: snapshot.background?.shells ?? [],
      backgroundAgents: snapshot.background?.agents ?? [],
      // 快照不带上下文占用：置为未知，宁可空着也不留上一个会话的数值
      contextUsage: { percent: null },
    });
    setRenameTitle(snapshot.session.title);
  }, [patchRuntime, updateMintStatus]);

  // 两个 store 对象只装 useState 的 setter 与 useCallback 包装（标识都稳定），收进 useMemo：
  // 避免每次 App 渲染新建对象 → 下层 hook 的 useCallback 跟着失效 → 输入卡 props 每帧换代。
  const sessionStore = useMemo<SessionActionsStore>(() => ({
    patchRuntime, migrateRuntime, setMintStatus: updateMintStatus, activeTurn,
    setPage, setProject, setBusy, setChatOrigin, setComposerControl, setSession, setSessions, setDraft, setAttachments,
    setModels, setMenuSession, setRenameTitle,
  }), [activeTurn, migrateRuntime, patchRuntime, setAttachments, setBusy, setChatOrigin, setComposerControl, setDraft,
    setMenuSession, setModels, setPage, setProject, setRenameTitle, setSession, setSessions, updateMintStatus]);

  const remoteStore = useMemo<RemoteEventsStore>(() => ({
    patchRuntime, setModels, setMintStatus: updateMintStatus, syncBackground, emitShellChunk,
    // Provider changes are global. Keep the rest of each session's runtime intact.
    resetSessionModels: (model) => setRuntime(current => Object.fromEntries(
      Object.entries(current).map(([id, state]) => [id, { ...state, model }]),
    )),
  }), [emitShellChunk, patchRuntime, syncBackground, updateMintStatus]);

  const actions = useSessionActions({
    client, project, session, page, running, draft, attachments, permission, thinking, model,
    menuSession, renameTitle, pendingAsk, fail, applySnapshot, store: sessionStore,
  });

  // 提交提问卡：答案由提问卡自己收集（PC 同款），这里只转交；回调保持稳定，卡上的 memo 才有效
  const submitAsk = useCallback((answers: AskAnswer[] | null) => { void actions.answerAsk(answers); }, [actions.answerAsk]);

  useRemoteEvents({
    client, deviceId: credential?.deviceId, page, project, session, streamMessageIds, activeTurn, refreshHome: refreshHomeSessions,
    refreshProjects, refreshSessions, store: remoteStore,
  });

  // MiBo 侧与项目侧互不依赖：它只跟自己的主机说话，切 tab 不会重建连接
  const mibo = useMiBo();
  const avatar = usePhoneAvatar(mibo.active?.deviceId,mibo.view?.profile.style ?? mibo.hostStatus?.appearanceStyle);
  /** MiBo 页内部的返回处理（任务详情）：App 的返回键先问它 */
  const miBoBackRef = useRef<(() => boolean) | null>(null);
  const registerMiBoBack = useCallback((handler: (() => boolean) | null) => { miBoBackRef.current = handler; }, []);
  /** 草稿留在 App 层，扫码等全屏流程也不会丢掉。 */
  const [miBoDraft, setMiBoDraft] = useState('');
  const [paperChatRequest, openPaperChat] = useState(0);
  /** 别的 App 分享进来的文字：交给 MiBo 输入卡追加到草稿 */
  const [sharedText, setSharedText] = useState<{ text: string; nonce: number }>();

  // 分享进来：启动时读一次，之后每次回到前台再读一次（singleTask 下新意图会写回 activity.intent）
  useEffect(() => {
    const handle = async (): Promise<void> => {
      const share = await consumeShare();
      if (!share || (!share.text && !share.images.length)) return;
      if (mibo.phase === 'unpaired') { showDialog('还没有连接 MiBo', '分享的内容没有导入'); return; }
      setTab('mibo');
      if (share.text) setSharedText({ text: share.text, nonce: Date.now() });
      if (!share.images.length) return;
      try { await mibo.addAttachments(await readSharedImages(share.images)); }
      catch (reason) { showDialog('导入图片失败', reason instanceof Error ? reason.message : String(reason)); }
    };
    void handle();
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void handle(); });
    return () => subscription.remove();
  }, [mibo.phase, mibo.addAttachments]);
  /** 扫码等待期间给用户看的一句话（MiBo 配对要等电脑点「允许」，光转圈没人知道在等什么） */
  const [busyHint, setBusyHint] = useState('');

  const handleScan = useCallback(async (uri: string) => {
    const previousPage = scanReturnPage.current;
    scanReturnPage.current = null;
    try {
      setPage(previousPage ?? 'home'); setBusy(true);
      const target = parsePairingUri(uri);
      // 上报设备名：用户自定义优先，其次是型号（iOS 拿不到系统里的设备名）
      const reportedName = await loadSelfName();
      if (target.kind === 'mibo') {
        // MiBo 码只带电脑地址：必须已经配过这台电脑，否则没有加密通道可用来取配对信息。
        // 只比对端口，不比对地址：MiBo 码里的 host 来自主机的局域网地址表，与配对凭证里的地址列表
        // 在多网卡/地址顺序不同时会对不上——那会把「已经配对好」误判成没配对。端口足以确认是这条路。
        if (!client || connection !== 'connected' || !credential || credential.port !== target.port) {
          throw new Error('先连上这台电脑，再扫 MiBo 码。已配对请到「项目」点选电脑；首次配对请先扫「工具箱 → 连接手机」的二维码。');
        }
        setBusyHint('等待电脑确认');
        await pairMiBoFromPc({ client, deviceName: reportedName });
        await mibo.reload();
        setSettingsSection(null);
        setTab('mibo');
        return;
      }
      const stored = await pairWithPc(target, reportedName, (code) => {
        setPairCode(code);
        setBusy(false);
      });
      const book = await saveDevice(stored);
      setDevices(book.devices); setActivePcId(book.activePcId);
      setPairCode(''); setSettingsSection(null); setTab('project'); setPage('home');
    } catch (e) { setPairCode(''); fail(e); } finally { setBusy(false); setBusyHint(''); }
  }, [fail, client, connection, credential, mibo.reload]);

  const openSessionMenu = useCallback((item: SessionListItem) => {
    setMenuSession(item); setRenameTitle(item.title); setSettingsOpen(true);
  }, []);

  /**
   * 换设备时清掉所有跟着设备走的视图状态：项目、会话列表、会话运行态缓存、流式 id、回合标记。
   * 不清的话切回来会先看到上一台的旧消息/旧列表（快照要等下一次打开才覆盖）。
   */
  const resetDeviceState = useCallback(() => {
    setProject(null);
    setSessions([]);
    setSession(null);
    setRuntime({});
    streamMessageIds.current = {};
    activeTurn.current = {};
  }, []);

  /** 打开一台设备：已连接就直接进会话；其余情况切过去并在连上后自动进入 */
  const openDevice = useCallback(async (device: StoredDevice) => {
    if (device.pcId === activePcId) {
      if (connection === 'connected') setPage('sessions');
      // 正在连：先记下来，连上后自动进入（重复点不会打断握手）
      else if (connection === 'connecting') setPendingPcId(device.pcId);
      else void client?.connect().catch(fail);
      return;
    }
    try {
      setConnection('connecting');
      // 上一台的项目/会话必须清掉：连上后会立刻进入会话页，留着就是「B 的标题 + A 的列表」，
      // 点开还会拿 A 的 projectId 去问 B（PC 那边会话不属于该项目 → SESSION_NOT_FOUND）
      resetDeviceState();
      const book = await setActiveDevice(device.pcId);
      setDevices(book.devices);
      setActivePcId(book.activePcId);
      setPendingPcId(device.pcId);
    } catch (e) {
      // 落盘失败：别把界面留在「正在连接」——那一行会一直转，像卡死
      setConnection('disconnected');
      fail(e);
    }
  }, [activePcId, client, connection, fail, resetDeviceState]);

  // 切过设备后：连上就自动进入它的会话列表（用户点的是「进这台」，不该让他再点一次）。
  // 等 project 一起就位再跳：否则会先看到一帧「选择项目」+ 空列表
  useEffect(() => {
    if (connection === 'connected' && project && pendingPcId && pendingPcId === activePcId) {
      setPendingPcId(null);
      setPage('sessions');
    }
  }, [activePcId, connection, pendingPcId, project]);

  const forgetPc = useCallback(() => {
    if (!credential) return;
    showDialog('移除此电脑？', `将删除与「${credential.pcName}」的配对凭证；会话数据从未保存在手机上`, [
      { text: '取消', style: 'cancel' },
      { text: '移除', style: 'destructive', onPress: () => void removeDevice(credential.pcId).then((book) => {
        setDevices(book.devices);
        setActivePcId(book.activePcId);
        resetDeviceState();
        setConnection(book.activePcId ? 'connecting' : 'disconnected');
        setPage('home');
        // 一台都不剩：把连接彻底收掉（否则会留着一条指向已删设备的 socket）
        if (!book.activePcId) { client?.close(); setClient(null); setConnection('disconnected'); }
      }).catch(fail) },
    ]);
  }, [client, credential, fail, resetDeviceState]);

  const showsSettings = settingsSection !== null && !busy && !pairCode;
  const dismissSettings = useCallback(() => setSettingsSection(null), []);
  const { close: closeSettings, closing, style: settingsStyle, underlay: settingsUnderlay } = useSettingsMotion(
    showsSettings && page !== 'scanner', dismissSettings,
  );
  const { loading, style: pageStyle, tabPosition } = useAppMotion(page, tab, !!pairCode, busy, dragWidth > 0);

  const goBack = useCallback(() => {
    if (pairCode) return true;
    if (settingsOpen) { setSettingsOpen(false); setMenuSession(null); return true; }
    if (page === 'scanner') {
      setPage(scanReturnPage.current ?? 'home');
      scanReturnPage.current = null;
      return true;
    }
    if (settingsSection) { closeSettings(); return true; }
    if (tab === 'cloud-assets') {
      setTab('mibo');
      return true;
    }
    // MiBo 侧先让它自己处理（任务详情开着就先关详情），处理不了才回到项目侧
    if (tab === 'mibo') { if (miBoBackRef.current?.()) return true; setTab('project'); return true; }
    if (page === 'chat') {
      if (chatOrigin === 'sessions') { setPage('sessions'); void refreshSessions(project); }
      else { setPage('home'); void refreshHomeSessions(); }
      return true;
    }
    // 二级页一律回设备列表：项目列表是从会话页标题进的，因此它也只回设备列表
    if (page === 'sessions' || page === 'projects') { setPage('home'); return true; }
    return false;
  }, [chatOrigin, page, pairCode, project, refreshHomeSessions, refreshSessions, settingsOpen, settingsSection, tab, closeSettings]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = BackHandler.addEventListener('hardwareBackPress', goBack);
    return () => subscription.remove();
  }, [goBack]);

  const activeModelProvider = useMemo(() => models?.providers.find((item) => item.id === models.currentProvider) ?? null, [models]);
  const activeModelCapabilities = useMemo(() => {
    const selectedModel = model || activeModelProvider?.currentModel;
    return activeModelProvider?.models.find((item) => item.id === selectedModel) ?? null;
  }, [activeModelProvider, model]);
  useEffect(() => {
    const declared = activeModelCapabilities?.thinkingLevels;
    const available = declared?.length ? THINKING_ORDER.filter((level) => declared.includes(level)) : [...THINKING_ORDER];
    // 能力变化只影响**当前会话**的输入卡：按当前会话落格，不动别的会话
    patchRuntime(activeSessionId, (current) => ({
      thinkingOptions: available,
      thinking: resolveThinkingLevel(current.thinking, available),
    }));
  }, [activeModelCapabilities, activeSessionId, patchRuntime]);
  const readAccountUsage = useMemo(() => {
    if (connection !== 'connected' || !client || !project || !models?.features?.accountUsage || !activeModelProvider) return undefined;
    const providerId = activeModelProvider.id;
    const projectId = project.id;
    return async () => parseAccountUsage(await client.command<unknown>('account.usage', {
      projectId, data: { providerId },
    }));
  }, [connection, client, project, models?.features?.accountUsage, activeModelProvider]);
  const optimizePrompt = useMemo(() => projectPromptOptimizer({
    client: connection === 'connected' ? client : null,
    projectId: project?.id, sessionId: session?.sessionId,
    enabled: models?.features?.promptOptimization, provider: activeModelProvider,
    model, thinking, randomId,
  }), [connection, client, project?.id, session?.sessionId, models?.features?.promptOptimization, activeModelProvider, model, thinking]);
  const permissionLabel = permission === 'readonly' ? '只读' : permission === 'full' ? '完全访问' : '标准';

  // 输入卡的 props 保持引用稳定：流式期间 App 每帧重渲染，props 不变时 memo(Composer) 直接跳过整块输入卡。
  // 依赖必须覆盖 ComposerProps 的每一项，漏项会让输入卡读到过期值。
  const composerHandlers = useMemo(() => ({
    onDraftChange: setDraft,
    onControlChange: setComposerControl,
    onSend: (text?: string) => void actions.send(text),
    onStop: () => void actions.stop(),
    onSelectModel: (modelId: string, level?: string) => actions.setRemoteSetting('model', modelId, level),
    onSelectPermission: (mode: PermissionMode) => void actions.setRemoteSetting('permission', mode),
    // 上限判定收进 appendAttachments（与桌面端同源），这里只负责落 state 与提示。
    // 读 attachments 快照而非函数式更新，是为了能拿到 notice 向用户说明超限原因；
    // 选择器是系统模态，两次选取不会并发，快照不会过期。
    onPickAttachments: (kind: AttachmentKind) => void pickAttachments(kind).then((items) => {
      if (!items.length) return;
      const result = appendAttachments(attachments, items);
      setAttachments(result.next);
      if (result.notice) showDialog('无法添加附件', result.notice);
    }).catch(fail),
    onRemoveAttachment: (id: string) => setAttachments((current) => current.filter((item) => item.id !== id)),
  }), [actions.send, actions.stop, actions.setRemoteSetting, attachments, fail]);

  const composer: ComposerProps = useMemo(() => ({
    draft, attachments, running, compacting, hasSession: !!session, permission, permissionLabel, thinking, thinkingOptions, model,
    dictationOwner: JSON.stringify([activePcId, project?.id, activeSessionId, settingsSection]),
    provider: activeModelProvider, readAccountUsage, optimizePrompt,
    accountUsageScope: JSON.stringify([activePcId, project?.id, activeModelProvider?.id]),
    contextPercent: contextUsage.percent, contextWindow: contextUsage.maxTokens ?? null, control: composerControl,
    ...composerHandlers,
  }), [activeModelProvider, readAccountUsage, optimizePrompt, activePcId, activeSessionId, project?.id, settingsSection, attachments, compacting, composerControl, composerHandlers, contextUsage.maxTokens, contextUsage.percent, draft, model,
    permission, permissionLabel, running, session, thinking, thinkingOptions]);

  if (!bootReady || !themeReady) return null;
  if (page === 'scanner') return <SafeAreaProvider>
    <AmbientBackground />
    <Animated.View style={[commonStyles.fill, pageStyle]}>
      <ScannerScreen onCancel={goBack} onScanned={(data) => void handleScan(data)} />
    </Animated.View>
  </SafeAreaProvider>;

  const cloudTab = <FeatureHubScreen computer={connection === 'connected' ? client ?? undefined : undefined} key={mibo.active?.deviceId} bottomInset={bottomNavHeight}
    mibo={mibo} onChat={draft => {
      if (draft) setMiBoDraft(before => before ? before + '\n' + draft : draft);
      openPaperChat(n => n + 1);
      setTab('mibo');
    }} />;
  const miboTab = <MiBoScreen pcConnected={connection === 'connected'} hasPc={!!devices.length} onProjects={() => { setPage('home'); setTab('project'); }} onOpenChannel={openChannel} mibo={mibo} onScan={openScanner} bottomInset={bottomNavHeight} registerBack={registerMiBoBack} onOpenSettings={openGeneralSettings} onOpenMiBoSettings={openMiBoSettings} coveredBySettings={settingsSection !== null || tab !== 'mibo'}
    paperChatRequest={paperChatRequest} sharedText={tab === 'mibo' ? sharedText : undefined} draft={miBoDraft} onDraftChange={setMiBoDraft}
    onSharedTextConsumed={() => setSharedText(undefined)} />;
  let projectTab: ReactNode;
  if (pairCode || page === 'home') projectTab = <HomeScreen
    devices={devices} activePcId={activePcId} connection={connection} refreshing={pulling}
    pairCode={pairCode} error={error} onMiBo={mibo.phase === 'unpaired' ? () => setTab('mibo') : undefined}
    onRefresh={() => {
      // 离线时下拉的意图是「再试一次」，不是「再查一次接口」——别让用户吃一张 command 失败弹窗
      if (connection !== 'connected') { void client?.connect().catch(fail); return; }
      setPulling(true);
      void refreshHomeSessions().finally(() => setPulling(false));
    }}
    onOpenDevice={(device) => void openDevice(device)}
    onAddDevice={openScanner}
    onOpenSettings={openGeneralSettings} bottomInset={bottomNavHeight} />;
  else if (page === 'projects') projectTab = <ProjectsScreen onOpenSettings={openGeneralSettings} bottomInset={bottomNavHeight} projects={projects} connection={connection}
    onBack={() => setPage('home')} onOpenProject={(item) => void refreshSessions(item)} />;
  else if (page === 'sessions') projectTab = <SessionsScreen activity={sessionActivity} onOpenSettings={openGeneralSettings} bottomInset={bottomNavHeight} blurTarget={sessionBackdrop} project={project} connection={connection} sessions={sessions}
    refreshing={reloading}
    onRefresh={() => { setReloading(true); void reloadSessions().finally(() => setReloading(false)); }}
    onBack={goBack} onSwitchProject={() => void refreshProjects()} onOpenSession={(item) => void actions.openSession(item)}
    onLongPressSession={openSessionMenu} onNewSession={() => void actions.startNewSession()} />;
  else projectTab = <CardSource.Provider value={cardSource}><GenerationSource.Provider value={imageSource}><ChatScreen onOpenSettings={openGeneralSettings} bottomInset={bottomNavHeight} connection={connection} messages={messages}
    pendingAsk={pendingAsk}
    onAnswerSubmit={submitAsk}
    backgroundShells={backgroundShells} backgroundAgents={backgroundAgents}
    onOpenShellOutput={(shell) => setViewingShell({ id: shell.id, command: shell.command })}
    onStopShell={(shellId) => void actions.stopShell(shellId)}
    onStopAgent={(delegationId, taskIndex) => void actions.stopAgent(delegationId, taskIndex)}
    running={running} mintStatus={mintStatus} mintIcon={mintIcon} composer={composer} onBack={goBack} /></GenerationSource.Provider></CardSource.Provider>;

  // 状态栏图标明暗跟主题走：深色主题上用浅色图标（PC 亦然）
  // 各业务页的玻璃页头统一延伸到系统状态栏，页头在内部避开顶端安全区。
  const safeEdges = ['bottom', 'left', 'right'] as const;
  return <SafeAreaProvider>
    <PhoneAvatar.Provider value={avatar}>
    <MiBoPackageHost mibo={mibo}>
    <AmbientBackground />
    <SafeAreaView style={commonStyles.safe} edges={pairCode ? safeEdges : ['left', 'right']}>
      <StatusBar style={effectiveMode === 'dark' ? 'light' : 'dark'} />
      {/* 内容铺满整页、底栏绝对定位浮在它上面：列表能滚到栏下面，栏的玻璃才有东西可模糊 */}
      <Animated.View style={[commonStyles.fill, settingsUnderlay]} pointerEvents={showsSettings ? 'none' : 'auto'}
        accessibilityElementsHidden={showsSettings}
        importantForAccessibility={showsSettings ? 'no-hide-descendants' : 'auto'}>
        <BlurTargetView ref={shellBlur} style={commonStyles.fill}>
          <AmbientBackground />
          <Animated.View style={[commonStyles.fill, pageStyle, { overflow: 'hidden' }]} pointerEvents={busy && !loading ? 'none' : 'auto'}
            accessibilityElementsHidden={busy && !loading}
            importantForAccessibility={busy && !loading ? 'no-hide-descendants' : 'auto'}>
            <RetainedTabScenes active={loading || pairCode ? null : tab} position={tabPosition} dragWidth={dragWidth}
              scenes={{ mibo: miboTab, project: projectTab, 'cloud-assets': cloudTab }} />
            {loading ? <LoadingView spinner title={busyHint || '正在加载 EasyMint'} subtitle={busyHint ? '请在电脑弹出的窗口里点「允许」' : undefined} />
              : pairCode ? projectTab : null}
          </Animated.View>
        </BlurTargetView>
        {!pairCode && <BottomTabs portrait={avatar.portrait}
          renderPortrait={size=><PortraitImage {...avatar.portrait} size={size}/>} blurTarget={shellBlur} onDragWidth={setDragWidth} position={tabPosition} onHeightChange={setBottomNavHeight} active={tab} onChange={setTab} badges={{ mibo: mibo.unread }} />}
      </Animated.View>
    </SafeAreaView>
    {showsSettings && settingsSection !== null && (
      <Animated.View style={[StyleSheet.absoluteFill, settingsStyle]} accessibilityViewIsModal
        pointerEvents={closing ? 'none' : 'auto'}>
        <SafeAreaView style={commonStyles.safe} edges={safeEdges}>
          <KeyboardAvoidingView style={commonStyles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <SettingsScreen section={settingsSection} onSectionChange={setSettingsSection}
            device={credential} connection={connection} selfName={selfName}
            onRenameSelf={(name) => {
              void (async () => {
                const next = await saveSelfName(name);
                setSelfName(next);
                const book = await renameSelf(next);
                setDevices(book.devices);
              })().catch(fail);
            }}
            onBack={closeSettings} onRepair={openScanner} onForget={forgetPc}
            connectionsContent={<MiBoConnections connectionRevision={mibo.connectionRevision} target={channelTarget} active={mibo.active} status={mibo.hostStatus} phase={mibo.phase}
              rpcForPairing={mibo.rpcForPairing} onManageHost={openMiBoSettings} onRetry={mibo.retry} />}
            miboContent={<MiBoSettings refreshAppearance={mibo.refreshView} features={(query, empty) => <BuiltinFeatures mibo={mibo} query={query} empty={empty} />} settingsRevision={mibo.connectionRevision} embedded key={mibo.active?.instanceId} rpc={mibo.rpc} rpcForHost={mibo.rpcForHost} revision={mibo.memoryRevision} visible={settingsSection==='mibo'}
              hosts={mibo.links} activeHostId={mibo.active?.instanceId} hostStatus={mibo.hostStatus}
              recovery={mibo.recovery} restartingService={mibo.restartingService} onRestartService={mibo.restartService}
              onScanHost={openScanner}
              onSwitchHost={(id) => { void mibo.switchTo(id).catch(fail); }}
              onRemoveHost={(id) => { void mibo.remove(id).catch(fail); }}
              connectionError={mibo.phase==='revoked'?mibo.error:undefined} />} />
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Animated.View>
    )}
    <SessionMenuModal blurTarget={sessionBackdrop} visible={settingsOpen} session={menuSession} renameTitle={renameTitle}
      onRenameTitleChange={setRenameTitle}
      onDismiss={() => { setSettingsOpen(false); setMenuSession(null); }}
      onRequestClose={() => setSettingsOpen(false)}
      onRename={() => void actions.renameSession()}
      onTogglePin={() => { if (menuSession) void actions.setPinned(!menuSession.pinnedAt); }} />
    <AndroidUpdateDialog enabled={androidStableUpdatesEnabled && Platform.OS === 'android'} />
    <ShellOutputSheet visible={!!viewingShell}
      shell={viewingShell ? { id: viewingShell.id, command: viewingShell.command, running: backgroundShells.some((item) => item.id === viewingShell.id) } : null}
      loadLog={actions.readShellLog} subscribeChunks={subscribeShellChunks}
      onStop={(shellId) => void actions.stopShell(shellId)} onClose={() => setViewingShell(null)} />
    </MiBoPackageHost>
    {avatar.visible && <AvatarPicker key={mibo.active?.deviceId}/>}
    </PhoneAvatar.Provider>
  </SafeAreaProvider>;
}
