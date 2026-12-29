/**
 * MiBo 协议类型 —— 桌面端 `app/shared/mibo-runtime.ts` 与 `app/shared/mintbot.ts` 的**子集镜像**。
 *
 * 只镜像手机端三页（聊天 / 任务 / 设置）真正会读到的字段；桌面端那边改了形状这里要跟着改。
 * 与 `src/protocol/types.ts` 同理：载荷无 schema，编译期发现不了漂移。
 */

/** 主机侧能力（`miboCapabilities` 的键全集） */
export type MiBoCapability =
  | import('./mibo-features').FeatureId
  | 'project-read' | 'project-work' | 'dispatch' | 'web' | 'memory' | 'schedule'
  | 'memory-maintenance' | 'follow-up' | 'automatic-discovery' | 'idle-compaction' | 'host-info';

export type MiBoHostRecovery = {
  instanceId:string;
  workerState:'starting'|'ready'|'stopping'|'stopped'|'failed';
  canRestart:boolean;
};
export type MiBoLinkState = 'unconfigured' | 'offline' | 'needs-model' | 'connected';
export type MiBoDeviceAccess = { manage: boolean; projects: boolean; editRole?: boolean };

/** `GET /status` 的返回（桌面 `serviceStatus` + `ownerId` + `access`） */
export type MiBoStatus = {
  remoteAccess?: {version:1;enabled:boolean;revision?:string;acknowledged?:boolean};
  remoteRoute?: boolean;
  mobilePetProtocol?: number;
  appearanceStyle?: MintBotStyle;
  protocol: number;
  instanceId: string;
  state: 'connected' | 'needs-model';
  model?: unknown;
  modelError?: string;
  capabilities?: Array<{ id: MiBoCapability; name: string; trigger: string; cost: string; configured: boolean; enabled: boolean }>;
  providerConfigured?: boolean;
  hostRuntime?: { deploymentMode?: 'cloud' | 'lan' | 'local'; host?: { hostname: string } };
  clientDevice?: { sameHost: boolean | null };
  historyPaging?: boolean;
  ownerId?: string;
  access: MiBoDeviceAccess;
};

export type MiBoDeviceInfo = {
  id: string; label: string; online: boolean;
  platform?: 'darwin' | 'win32' | 'linux';
  currentClient?: boolean;
  access?: MiBoDeviceAccess;
};

// ── 聊天 ────────────────────────────────────────────────────────────────

export type MintBotModelRef = { provider: string; id: string };
export type MintBotStyle = 'maid' | 'energy' | 'overtime' | 'builder' | 'teacher' | 'catgirl' | 'catgirl-nap';
export type MintBotChatThinking = 'off' | 'low' | 'medium' | 'high';

export type MintBotProfile = {
  name: string;
  style: MintBotStyle;
  model?: MintBotModelRef;
  chatThinking?: MintBotChatThinking;
  automaticFollowUps?: boolean;
};

export type MintBotQuote = { ref: string; role: "user" | "assistant"; text: string; truncated?: true };

export type MintBotMessage = {
  platform?: "qq"|"weixin";
  quote?: MintBotQuote;
  role: 'user' | 'assistant';
  requestId?: string;
  replyTopic?: { id: string; title: string };
  issue?: string;
  noticeId?: string;
  text: string;
  reaction?: string;
  userReaction?: string;
  attachments?: string;
  attachedFileNames?: string[];
  imageCount?: number;
  files?: { id: string; path: string; size?:number }[];
};

/** 带稳定引用与时间戳的聊天消息（`view` / `history-page` 返回） */
export type MintBotChatMessage = MintBotMessage & { replyToRequestId?: string; ref: string; timestamp: number; read?: boolean };

export type MintBotAttachment = { id: string; name: string; fingerprint: string; isImage?: true };
export type MintBotSource = { projectId: string | null; sessionId?: string };

/** `view(limit)` 的返回（桌面 `MintBotView`） */
export type MintBotView = {
  chatDisplayLimit?:number; platformMessages?: MintBotChatMessage[]; hasOlderPlatformMessages?:boolean;
  generation: string;
  sequence: number;
  profile: MintBotProfile;
  messages: MintBotChatMessage[];
  hasOlder: boolean;
  target: MintBotSource | null;
  inputError?: string;
  busy: boolean;
  supportsVoiceContinuation?: boolean;
  supportsVoiceHandoff?: boolean;
  supportsContinuousChat?: boolean;
  supportsTodos?: boolean;
  pluginDirectory?: import("./mibo-package").PackageDirectory;
  paperVersion?: 1;
  extensions?: Record<import('./mibo-features').FeatureId, boolean>;
  paperChange?: string;
  supportsMessageReply?: boolean;
  supportsUserReactions?: boolean;
  queuedRequestIds?: string[];
  generatingImage?: string;
  turnId?: string;
  replyCount: number;
  draftAttachments: MintBotAttachment[];
};

export type MintBotHistoryPage = { generation: string; messages: MintBotChatMessage[]; hasOlder: boolean };

// ── 任务 ────────────────────────────────────────────────────────────────

export type MintBotTopicState = 'running' | 'waiting' | 'completed' | 'ended';
export type MintBotTopicSummary = { id: string; scheduleId?: string; title: string; state: MintBotTopicState; summary: string; updatedAt: number };
export type MintBotTopicView = {
  topic: MintBotTopicSummary & { progress: Array<{ id: string; text: string; timestamp: number }> };
  messages: MintBotChatMessage[];
  hasOlder: boolean;
};

export type MintBotTaskState =
  | 'recorded' | 'submitted' | 'received' | 'running' | 'queued' | 'stopping'
  | 'stopped' | 'uncertain' | 'result' | 'failed' | 'interrupted' | 'waiting' | 'attention';

export type MintBotTaskSummary = {
  id: string; runId: string; revision: number;
  kind: 'research' | 'work' | 'session' | 'parent' | 'dialogue';
  title: string; instruction: string; state: MintBotTaskState;
  projectId?: string; projectName?: string; roleName?: string; agentId?: string;
  sessionId?: string; paused?: boolean;
  result?: string; error?: string;
};

// ── 设置 ────────────────────────────────────────────────────────────────

export type MintBotRoleSnapshot = { rules: string; revision: string };
export type MintBotModel = MintBotModelRef & { providerLabel: string; label: string; thinking: string[]; isDefault: boolean };

/** 事件通道名（桌面 `mibo-link.ts` 的 `events`） */
export const MIBO_EVENT_CHANNELS = [
  'mintbot:changed', 'mintbot:tasks-changed', 'mintbot:companion-changed', 'memory:changed',
  'mintbot:schedule-notice', 'mintbot:settings-changed', 'mintbot:devices-changed',
] as const;
export type MiBoEventChannel = typeof MIBO_EVENT_CHANNELS[number];

export type MiBoEvent = { id: number; channel: MiBoEventChannel; value?: unknown };
