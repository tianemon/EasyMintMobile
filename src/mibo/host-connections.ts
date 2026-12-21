import { z } from 'zod';
import { toQR } from 'toqr';
import type { MiBoCredential } from './credential-store';

/** Mirrors the host's public view only. Never treat a credential in a response as a draft. */
const key = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]*$/).refine(k => !(k in Object.prototype));
const sender = z.string().min(1).max(256).regex(/^[^\s,，\x00-\x1f\x7f]+$/);
export type ConnectionTarget = { id: string; clear: boolean };
export function connectionTarget(text: string): ConnectionTarget | undefined {
  const match = /\[[^\]\n]{1,120}\]\(mibo:\/\/connections\/(weixin|qq|dingtalk|feishu|wecom|lark)(\/clear)?\)/.exec(text);
  return match ? { id: match[1]!, clear: !!match[2] } : undefined;
}

const instant = z.number().int().nonnegative();
const groupId = z.string().min(1).max(512).regex(/^[^\s\p{Cc}\p{Cf}]+$/u);
// Preserve values from older hosts during a profile save; mobile does not edit retention.
const legacyRetention = z.object({
  mode: z.enum(['short', 'long']), ttlMinutes: z.number().int().min(0).max(10080),
  maxRounds: z.number().int().min(0).max(200), maxChars: z.union([z.literal(0), z.number().int().min(1000).max(64000)]),
}).partial();
const policy = legacyRetention.extend({
  duties: z.string().max(2000).regex(/^(?:[^\p{Cc}]|[\r\t\n])*$/u),
  style: z.enum(['free', 'lively', 'gentle', 'cool', 'witty', 'professional']).optional(),
});
export type GroupPolicy = z.infer<typeof policy>;
export type GroupDefaults = GroupPolicy & { revision: number };
export type SaveDefaults = { id: 'group-defaults'; instanceId: string; revision: number; groupDefaults: GroupPolicy };
const groupBehavior = z.object({
  receiveMode: z.enum(['mentions', 'all']).optional(),
  replyMode: z.enum(['mentions', 'model']).optional(),
});
const groups = z.array(policy.partial().extend({ groupId, duties: policy.shape.duties, ...groupBehavior.shape }))
  .max(64).refine(rows => new Set(rows.map(row => row.groupId)).size === rows.length);
export type GroupSettings = z.infer<typeof groups>[number];
export type GroupBehavior = z.infer<typeof groupBehavior>;
export const groupForwardingLimits = { rules: 20, length: 500 } as const;
const forwarding = z.object({
  enabled: z.boolean(),
  rules: z.array(z.string().trim().min(1).max(groupForwardingLimits.length)
    .regex(/^(?:[^\p{Cc}]|[\r\t\n])*$/u)).max(groupForwardingLimits.rules),
});
export type GroupForwarding = z.infer<typeof forwarding>;
const displayName = z.string().trim().min(1)
  .refine(value => Array.from(value).length <= 64 && !/[\p{Cc}\p{Cf}]/u.test(value));
const groupChat = z.object({
  lastGroupId: groupId.optional(),
  knownGroupIds: z.array(groupId),
  groups,
  groupNames: z.record(groupId, displayName).optional().catch(undefined),
  capabilities: z.object({
    receiveAll: z.literal(true).optional(), modelReply: z.literal(true).optional(),
  }).optional(),
});
const channelSchema = z.object({
  id: key, name: z.string(), description: z.string(),
  fields: z.array(z.object({
    key, label: z.string(), secret: z.boolean(), required: z.boolean(), hint: z.string().optional(),
  })),
  values: z.record(key, z.string()), configuredSecrets: z.array(key), enabled: z.boolean(),
  revision: z.number().int().nonnegative(), allowedSenders: z.array(sender).max(128),
  autoWake: z.boolean().optional(), historyCount: instant.optional(), ownerSenderId: z.union([sender, z.literal('')]).optional(),
  status: z.enum(['disabled', 'connecting', 'connected', 'error']), error: z.string().optional(),
  lastReceivedAt: instant.optional(), lastReplyAt: instant.optional(), lastSenderId: sender.optional(),
  lastSenderDirect: z.boolean().optional(), pairingSenderId: sender.optional(), groupMentionsOpen: z.literal(true).optional(),
  qqPairing: z.object({ code: z.string().regex(/^[0-9]{6}$/), expiresAt: instant }).optional().catch(undefined),
  groupForwarding: forwarding.optional(),
  groupChat: groupChat.optional(),
  login: z.object({
    loginId: z.string().min(1), challengeId: z.string().min(1).optional(),
    state: z.enum(['pending', 'scanned', 'pin_required', 'error']), qrContent: z.string().max(4096).optional(),
    error: z.string().optional(), expiresAt: instant.optional(),
  }).optional(),
});
const snapshot = z.object({
  instanceId: z.string().min(1), channels: z.array(channelSchema),
  platformChatDisplay:z.object({enabled:z.boolean(),revision:instant}).optional(),
  groupDefaults: policy.extend({ revision: instant }).optional(),
  resetGroup: z.object({ id: key, groupId }).optional(),
});

export type Channel = z.infer<typeof channelSchema>;
export type SaveChatDisplay={instanceId:string;id:'chat-display';revision:number;enabled:boolean};
export type HostConnections = z.infer<typeof snapshot>;
export type ChannelDraft = {
  groups?: GroupSettings[]; groupForwarding?: GroupForwarding;
  revision: number; enabled: boolean; autoWake?: boolean; values: Record<string, string>; clearSecrets: string[]; senders: string;
};
export type ChannelPatch = {
  groupChat?: { groups: GroupSettings[] }; groupForwarding?: GroupForwarding;
  instanceId: string; id: string; revision: number; enabled: boolean;
  autoWake?: boolean; ownerSenderId?: string;
  values: Record<string, string>; clearSecrets?: string[]; allowedSenders: string[];
};

export function securePairing(host: MiBoCredential) {
  try {
    const url = new URL(host.url);
    // Only an exact paired origin makes native /chat redirect protection applicable.
    return url.protocol === 'https:' && host.url === url.origin &&
      /^[a-f0-9]{64}$/i.test(host.fingerprint.replaceAll(':', ''));
  } catch { return false; }
}

export type GroupProfile = Pick<GroupPolicy, 'duties' | 'style'>;
export function hasGroupProfile(group: GroupProfile | undefined) {
  return Boolean(group?.duties || group?.style);
}
function hasLegacyRetention(group: GroupSettings) {
  return Object.keys(legacyRetention.shape).some(field => group[field as keyof z.infer<typeof legacyRetention>] !== undefined);
}
function sameProfile(a: GroupProfile, b: GroupProfile) {
  return a.style === b.style && a.duties === b.duties;
}
function sameForwarding(actual: GroupForwarding | undefined, expected: GroupForwarding) {
  return actual?.enabled === expected.enabled && actual.rules.length === expected.rules.length &&
    expected.rules.every((rule, index) => rule === actual.rules[index]);
}
const receiveMode = (group?: GroupBehavior) => group?.receiveMode ?? 'mentions';
const replyMode = (group?: GroupBehavior) => group?.replyMode ?? 'mentions';
function hasGroupSettings(group: GroupSettings) {
  return hasGroupProfile(group) || receiveMode(group) !== 'mentions' || replyMode(group) !== 'mentions';
}
function sameGroups(actual: GroupSettings[] | undefined, expected: GroupSettings[]) {
  const saved = actual?.filter(hasGroupSettings);
  const edited = expected.filter(hasGroupSettings);
  return saved?.length === edited.length && edited.every(row => saved.some(g =>
    g.groupId === row.groupId && sameProfile(g, row) &&
    receiveMode(g) === receiveMode(row) && replyMode(g) === replyMode(row)));
}

export function readConnections(data: unknown, instanceId: string, saved?: ChannelPatch | SaveDefaults | SaveChatDisplay) {
  const parsed = snapshot.safeParse(data);
  if (!parsed.success || parsed.data.instanceId !== instanceId) return;
  const { channels } = parsed.data;
  if (new Set(channels.map(c => c.id)).size !== channels.length) return;
  for (const c of channels) {
    if (new Set(c.fields.map(f => f.key)).size !== c.fields.length) return;
    c.values = Object.fromEntries(c.fields.filter(f => !f.secret).map(f => [f.key, c.values[f.key] ?? '']));
    if (c.id !== 'qq' || !c.enabled || c.status !== 'connected' || c.ownerSenderId) delete c.qqPairing;
    if (c.groupChat?.groupNames) {
      const known = new Set(c.groupChat.knownGroupIds);
      c.groupChat.groupNames = Object.fromEntries(Object.entries(c.groupChat.groupNames).filter(([id]) => known.has(id)));
    }
  }
  if(saved && !('groupDefaults' in saved) && !('values' in saved)){
    const display=parsed.data.platformChatDisplay;
    if(saved.id!=="chat-display" || !display || display.enabled!==saved.enabled || display.revision<=saved.revision)return;
  } else if (saved && 'groupDefaults' in saved) {
    const defaults = parsed.data.groupDefaults;
    if (!defaults || defaults.revision <= saved.revision || !sameProfile(defaults, saved.groupDefaults)) return;
  } else if (saved && !channels.some(c => c.id === saved.id && c.revision > saved.revision &&
    (!saved.groupForwarding || (c.groupChat && sameForwarding(c.groupForwarding, saved.groupForwarding))) &&
    (!saved.groupChat || sameGroups(c.groupChat?.groups, saved.groupChat.groups)) &&
    (saved.ownerSenderId === undefined || saved.ownerSenderId === (c.ownerSenderId ?? '')) &&
    (saved.autoWake === undefined || saved.autoWake === c.autoWake))) return;
  return parsed.data;
}

export function editChannel(channel: Channel): ChannelDraft {
  return {
    revision: channel.revision, enabled: channel.enabled, autoWake: channel.autoWake, values: channel.values,
    senders: channel.allowedSenders.join('\n'), clearSecrets: [],
  };
}

export function senderList(input: string) {
  return [...new Set(input.split(/[\r\n,，]/).map(id => id.trim()).filter(Boolean))];
}

export const hasOwnerBinding = (channel: Channel) => channel.autoWake !== undefined;

export function ownerCandidate(channel: Channel) {
  if (channel.id === 'qq' || !hasOwnerBinding(channel) || channel.ownerSenderId || channel.login) return;
  return channel.pairingSenderId ?? (channel.enabled && channel.status === 'connected' && channel.lastSenderDirect === true
    ? channel.lastSenderId : undefined);
}

export function channelPatch(instanceId: string, channel: Channel, draft: ChannelDraft):
  { error: string } | { patch: ChannelPatch; changed: boolean } {
  if (channel.revision !== draft.revision) return { error: '其他设备已更新此连接，请重新载入再编辑' };
  let allowedSenders = senderList(draft.senders);
  if (allowedSenders.length > 128 || !allowedSenders.every(id => sender.safeParse(id).success))
    return { error: '最多 128 个 ID，每个不超过 256 个字符，不能包含空格' };
  const values: Record<string, string> = {};
  const clearSecrets: string[] = [];
  for (const field of channel.fields) {
    const { key, secret, required, label } = field;
    const value = draft.values[key]?.trim() ?? '';
    const stored = secret && channel.configuredSecrets.includes(key);
    const clear = stored && draft.clearSecrets.includes(key);
    if (clear) clearSecrets.push(key);
    if (value.length > 4096 || /[\x00-\x1f\x7f]/.test(value))
      return { error: label + ' 不能超过 4096 字符或包含控制字符' };
    if (required && draft.enabled && (clear || (!value && !stored)))
      return { error: '启用前请填写' + label };
    if (!clear && (secret ? !!value : value !== (channel.values[key] ?? ''))) values[key] = value;
  }
  const keys = Object.keys(values);
  const changingBot = clearSecrets.length || keys.some(k => ['appId', 'botId', 'clientId', 'botToken'].includes(k));
  if (changingBot && hasOwnerBinding(channel)) allowedSenders = [];
  if (allowedSenders.length && channel.allowedSenders.length && changingBot)
    return { error: '更换机器人或清除密钥前，请先清空允许名单，保存后重新核对身份' };
  let groupChat: ChannelPatch['groupChat'];
  if (draft.groups) {
    if (changingBot || !channel.groupChat) return { error: '请将群聊设置与更换机器人分开保存' };
    const checked = groups.safeParse(draft.groups.map(g => ({ ...g, duties: g.duties.trim() }))
      .filter(g => hasGroupProfile(g) || hasLegacyRetention(g) || g.receiveMode !== undefined || g.replyMode !== undefined));
    if (!checked.success) return { error: '最多设置 64 个群聊，请核对群聊设置和文字长度' };
    const { capabilities } = channel.groupChat;
    for (const group of checked.data) {
      const current = channel.groupChat.groups.find(g => g.groupId === group.groupId);
      if ((!capabilities?.receiveAll && receiveMode(group) !== receiveMode(current)) ||
        (!capabilities?.modelReply && replyMode(group) !== replyMode(current))) {
        return { error: '此连接不支持修改群聊收发方式' };
      }
    }
    if (!sameGroups(channel.groupChat.groups, checked.data)) groupChat = { groups: checked.data };
  }
  let groupForwarding: GroupForwarding | undefined;
  if (draft.groupForwarding) {
    if (!channel.groupChat || !channel.groupForwarding) return { error: '此连接不支持群聊转发' };
    const checked = forwarding.safeParse({ enabled: draft.groupForwarding.enabled,
      rules: draft.groupForwarding.rules.map(rule => rule.trim()).filter(Boolean) });
    if (!checked.success) return { error: '最多 20 条转发规则，每条不超过 500 字，不能包含无效字符' };
    if (!sameForwarding(channel.groupForwarding, checked.data)) {
      if (changingBot) return { error: '请将群聊转发与更换机器人分开保存' };
      groupForwarding = checked.data;
    }
  }
  const changed = !!groupForwarding || !!groupChat || draft.autoWake !== channel.autoWake || !!keys.length || !!clearSecrets.length || channel.enabled !== draft.enabled ||
    allowedSenders.join('\n') !== channel.allowedSenders.join('\n');
  return { patch: { instanceId, id: channel.id, revision: draft.revision, enabled: draft.enabled,
    values, allowedSenders, ...(groupForwarding && { groupForwarding }),
    ...(groupChat && { groupChat }), ...(draft.autoWake !== undefined && { autoWake: draft.autoWake }), ...(clearSecrets.length ? { clearSecrets } : {}) }, changed };
}

/** QR data is opaque, never opened or fetched. Four light modules on each side for the quiet zone. */
export function localQr(content: string) {
  try {
    const grid = toQR(content, 0);
    const n = Math.sqrt(grid.length);
    const runs: string[] = [];
    for (let y = 0; y < n; y++) {
      let x = 0;
      while (x < n) {
        if (!grid[y * n + x]) { x++; continue; }
        const start = x;
        while (x < n && grid[y * n + x]) x++;
        runs.push('M' + (4 + start) + ' ' + (4 + y) + 'h' + (x - start) + 'v1H' + (4 + start) + 'z');
      }
    }
    return { size: n + 8, path: runs.join('') };
  } catch { return; }
}
