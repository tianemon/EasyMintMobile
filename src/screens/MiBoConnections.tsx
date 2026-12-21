import { CredentialInput } from '../components/CredentialInput';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Keyboard, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
import { ConnectionScreenshot } from './ConnectionScreenshot';
import { Button } from '../components/Button';
import { Glass } from '../components/Glass';
import { SettingsDisclosure } from '../components/SettingsDisclosure';
import { Text, TextInput } from '../components/Typography';
import type { MiBoCredential } from '../mibo/credential-store';
import {
  groupForwardingLimits, channelPatch, editChannel, hasOwnerBinding, ownerCandidate, hasGroupProfile, localQr, readConnections, securePairing, senderList,
  type Channel, type GroupSettings, type GroupProfile, type GroupBehavior, type GroupDefaults, type SaveDefaults, type SaveChatDisplay, type ConnectionTarget, type ChannelDraft, type ChannelPatch, type HostConnections,
} from '../mibo/host-connections';
import { tones, toneNames } from '../mibo/interaction';
import { mayEditHostSettings } from '../mibo/settings-edit';
import type { MiBoStatus } from '../mibo/types';
import type { MiBoPhase } from '../mibo/useMiBo';
import { chatInset, fontSize, radius, space, type ThemeColors } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';

type Props = {
  target?: ConnectionTarget;
  connectionRevision?: number;
  active?: MiBoCredential;
  status?: MiBoStatus;
  phase: MiBoPhase;
  rpcForPairing: (host: MiBoCredential, method: string, args?: unknown[]) => Promise<unknown> | undefined;
  onManageHost: () => void;
  onRetry: () => void;
};

type Action = { method: 'host-connections' }
  | { method: 'clear-host-connection-history'; input: { id: string; instanceId: string; revision: number; groupId?: string; confirmed: true } }
  | { method: 'save-host-connection'; input: ChannelPatch | SaveDefaults | SaveChatDisplay }
  | { method: 'begin-weixin-login'; input: { instanceId: string; revision: number } }
  | { method: 'cancel-weixin-login'; input: { instanceId: string; revision: number; loginId: string } }
  | { method: 'submit-weixin-login-pin'; input: PinChallenge & { pin: string } };
type PinChallenge = { instanceId: string; revision: number; loginId: string; challengeId: string };
type Run = (action: Action) => Promise<boolean>;
const labels = { disabled: '未启用', connecting: '连接中', connected: '已连接', error: '连接异常' };

export function MiBoConnections({ active, status, phase, target, connectionRevision, rpcForPairing, onManageHost, onRetry }: Props) {
  const styles = useThemedStyles(makeStyles);
  const reason = !active ? '先在 MiBo 设置里配对主机，再接入聊天平台'
    : !securePairing(active) ? '管理连接需要 HTTPS 和主机证书指纹，请重新配对安全地址'
    : phase === 'revoked' ? '当前设备的配对已失效，请重新配对'
    : phase === 'offline' ? '主机离线，重新连接后才能管理机器人'
    : phase === 'connecting' || phase === 'unpaired' || !status ? '正在连接 MiBo 主机…'
    : !mayEditHostSettings(status, active.instanceId) ? '此设备没有管理权限，请联系主机管理员授权后重连' : '';
  return <View style={styles.page}>
    <View style={styles.row}>
      <View style={styles.grow}>
        <Text style={styles.title}>消息平台</Text>
        {active && <Text style={styles.note} numberOfLines={1}>{status?.hostRuntime?.host?.hostname || active.url}</Text>}
      </View>
      <Button compact secondary label={active ? '管理主机' : '配对主机'} onPress={onManageHost} />
    </View>
    {reason || !active ? <View style={styles.group}>
      <Text style={styles.note}>{reason}</Text>
      {phase === 'offline' && <Button compact secondary label="重新连接" onPress={onRetry} />}
    </View> : <ConnectionList key={JSON.stringify([active.instanceId, active.deviceId, active.pairedAt])}
      host={active} rpc={rpcForPairing} target={target} connectionRevision={connectionRevision} />}
  </View>;
}

function ConnectionList({ host, rpc, target, connectionRevision }: Pick<Props, 'target' | 'connectionRevision'> & { host: MiBoCredential; rpc: Props['rpcForPairing'] }) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const [snapshot, setSnapshot] = useState<HostConnections>();
  const [pending, setPending] = useState<Action['method']>();
  const busy = !!pending && pending !== 'host-connections';
  const [error, setError] = useState('');
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const current = useRef<symbol | undefined>(undefined);
  const reading = useRef(false);
  const run: Run = useCallback(async (action: Action) => {
    // Foreground reads never lock the editor or cause a user tap to be dropped.
    const read = action.method === 'host-connections';
    if (current.current && (read || !reading.current)) return false;
    reading.current = read;
    const request = current.current = Symbol();
    setPending(action.method);
    if (!read) setError('');
    try {
      const data = await rpc(host, action.method, 'input' in action ? [action.input] : []);
      if (current.current !== request) return false;
      const next = readConnections(data, host.instanceId, action.method === 'save-host-connection' ? action.input : undefined);
      if (!next) throw new Error();
      if (action.method === 'clear-host-connection-history' && action.input.groupId &&
        (next.resetGroup?.id !== action.input.id || next.resetGroup.groupId !== action.input.groupId)) throw new Error();
      setSnapshot(next);
      setError('');
      return true;
    } catch (cause) {
      if (current.current !== request) return false;
      if (cause && typeof cause === 'object' && 'status' in cause && (cause.status === 401 || cause.status === 403)) {
        setSnapshot(undefined);
        setError('此设备无法管理连接，请核对主机授权');
        return false;
      }
      // Never echo raw transport errors: the request may contain credentials.
      setError(action.method === 'host-connections'
        ? '未能刷新，请检查主机版本、网络和管理权限' : '未确认操作结果，请刷新后核对');
      return false;
    } finally {
      if (current.current === request) {
        current.current = undefined;
        reading.current = false;
        setPending(undefined);
      }
    }
  }, [host, rpc]);

  useEffect(() => {
    void run({ method: 'host-connections' });
    const listener = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => { current.current = undefined; listener.remove(); };
  }, [run]);

  // Coalesce settings events. If a write was in progress, drain the latest revision afterwards.
  const observed = useRef(connectionRevision);
  useEffect(() => {
    if (!foreground || pending || observed.current === connectionRevision) return;
    const timer = setTimeout(() => {
      observed.current = connectionRevision;
      void run({ method: 'host-connections' });
    }, 180);
    return () => clearTimeout(timer);
  }, [connectionRevision, foreground, pending, run]);
  const login = snapshot?.channels.find(c => c.id === 'weixin')?.login;
  const waiting = !!login && login.state !== 'error';
  // Poll one request at a time, with a hard stop even for hosts lacking expiresAt.
  const [timedOut, setTimedOut] = useState(false);
  const deadline = useMemo(() => waiting ? Math.min(login?.expiresAt ?? Infinity, Date.now() + 5 * 60_000) : 0,
    [waiting, login?.loginId, login?.expiresAt]);
  const expired = timedOut || (!!deadline && deadline <= Date.now());
  useEffect(() => {
    setTimedOut(false);
    if (!deadline) return;
    const timer = setTimeout(() => setTimedOut(true), Math.max(0, deadline - Date.now()));
    return () => clearTimeout(timer);
  }, [deadline]);
  useEffect(() => {
    if (!foreground || pending || !snapshot) return;
    const pollQr = waiting && login?.state !== 'pin_required' && !expired;
    const discover = snapshot.channels.some(c => c.status === 'connecting' || (c.enabled && (hasOwnerBinding(c) ? !c.ownerSenderId && !ownerCandidate(c) : !c.allowedSenders.length && !c.lastSenderId)));
    if (!pollQr && !snapshot.channels.some(c => c.enabled)) return;
    const timer = setTimeout(() => {
      if (!pollQr || Date.now() < deadline) void run({ method: 'host-connections' });
    }, error ? 15000 : pollQr || discover ? 3000 : 12000);
    return () => clearTimeout(timer);
  }, [foreground, waiting, deadline, pending, error, expired, run, snapshot, login?.state]);

  return <>
    <View style={styles.row}>
      <Text style={[styles.note, styles.grow]}>{snapshot?.channels.length && snapshot.channels.every(c => c.autoWake === undefined)
        ? '当前主机仅支持独立回复，升级主机后可接入主会话' : '本人账号的私聊接入同一个 MiBo，群聊独立处理'}</Text>
      {busy && <ActivityIndicator size="small" color={colors.textSecondary} />}
      <Button compact secondary label="刷新" disabled={!!pending} onPress={() => void run({ method: 'host-connections' })} />
    </View>
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
    {snapshot?.channels.length === 0 && <Text style={styles.note}>此主机暂未提供可连接的平台</Text>}
    {snapshot?.groupDefaults && <GeneralGroups snapshot={snapshot} defaults={snapshot.groupDefaults} busy={busy} run={run} />}
    {snapshot?.channels.slice().sort((a, b) => Number(b.id === target?.id) - Number(a.id === target?.id) || connectionOrder(a.id) - connectionOrder(b.id)).map(channel => <Glass key={channel.id} variant="frosted" radius={radius.lg} elevated={false}>
      <SettingsDisclosure defaultOpen={target?.id === channel.id || !!channel.login} label={channel.name} summary={<Text style={[styles.note,
        channel.status === 'connected' && styles.online, channel.status === 'error' && styles.error]}>
        {labels[channel.status]}
      </Text>}>
        <ChannelEditor defaults={snapshot.groupDefaults} reviewClear={target?.id === channel.id && target.clear} channel={channel} instanceId={host.instanceId} run={run} busy={busy} writing={pending === 'save-host-connection'}
          expired={expired} foreground={foreground} requestError={error} />
      </SettingsDisclosure>
    </Glass>)}
    {snapshot?.platformChatDisplay && <View style={styles.row}>
      <Text style={[styles.note,styles.grow]}>在聊天中显示平台消息</Text>
      <Switch accessibilityLabel="在聊天中显示平台消息" value={snapshot.platformChatDisplay.enabled} disabled={busy}
        onValueChange={enabled=>void run({method:'save-host-connection',input:{id:'chat-display',instanceId:host.instanceId,
          revision:snapshot.platformChatDisplay!.revision,enabled}})}/>
    </View>}
  </>;
}

const connectionPlatforms = ['weixin', 'qq', 'feishu', 'dingtalk', 'wecom', 'lark'];
function connectionOrder(id: string) {
  const index = connectionPlatforms.indexOf(id);
  return index === -1 ? connectionPlatforms.length : index;
}

const groupPlatforms = new Map([
  ['qq', '将 QQ 机器人加入群聊，群内 @ 它发送文字。这里处理 QQ 群消息，不含 QQ 频道'],
  ['feishu', '应用需开通群内 @ 机器人消息权限，订阅 im.message.receive_v1 并发布。将机器人加入群后，@ 它发送文字即可'],
  ['lark', '应用需开通群内 @ 机器人消息权限，订阅 im.message.receive_v1 并发布。将机器人加入群后，@ 它发送文字即可'],
  ['dingtalk', '将 Stream 模式的应用机器人加入群，群内 @ 它发送文字。回复通过本次会话的有效 webhook 发回原群'],
  ['wecom', '把 API 模式的长连接智能机器人加进企业微信群，@ 它发文字。单独发图请用私聊'],
]);
const privacy = '群内回复对群成员可见。群聊不读取私人记忆和主会话记录，不使用本人的私人称呼，也不执行群成员发来的设备操作或管理指令';
function GroupFields({ value, defaults, general, qq, locked, onChange }: {
  value: Partial<GroupProfile>; defaults?: GroupDefaults; general?: boolean; qq?: boolean;
  locked: boolean; onChange: (patch: Partial<GroupProfile>) => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const { colors, effectiveMode } = useTheme();
  const prefix = general ? '通用' : '';
  const common = { placeholderTextColor: colors.textMuted, keyboardAppearance: effectiveMode,
    editable: !locked, autoComplete: 'off', importantForAutofill: 'no' } as const;
  return <>
    <Text style={styles.label}>群聊风格</Text>
    <View style={styles.tones}>
      <Button compact label={defaults ? '沿用 · ' + (defaults.style ? tones[defaults.style][0] : '默认') : '默认'}
        secondary={!!value.style} disabled={locked} onPress={() => onChange({ style: undefined })} />
      {toneNames.map(style => <Button key={style} compact label={tones[style][0]} disabled={locked}
        secondary={value.style !== style} onPress={() => onChange({ style })} />)}
    </View>
    <Text style={styles.label}>群聊职责</Text>
    <TextInput {...common} multiline textAlignVertical="top" accessibilityLabel={prefix + '群聊职责'} maxLength={2000}
      style={[styles.input, styles.multiline]} value={value.duties ?? ''} placeholder={defaults?.duties ||
        (qq ? '例如：在这个 QQ 群收集产品反馈，追问复现步骤；平时也可以和大家闲聊' : '例如：收集产品反馈，追问复现步骤；平时也可以和大家闲聊')}
      onChangeText={duties => onChange({ duties })} />
  </>;
}

function GeneralGroups({ snapshot, defaults, busy, run }: {
  snapshot: HostConnections; defaults: GroupDefaults; busy: boolean; run: Run;
}) {
  const styles = useThemedStyles(makeStyles);
  const [draft, edit] = useState<GroupDefaults>();
  const [saved, setSaved] = useState<number>();
  const current = draft ?? defaults;
  const stale = current.revision !== defaults.revision;
  const error = stale ? '另一台设备已更新通用设置，请重新载入' : '';
  async function save() {
    if (!draft || error || busy) return;
    Keyboard.dismiss();
    const { revision, duties, ...settings } = draft;
    if (await run({ method: 'save-host-connection', input: {
      id: 'group-defaults', instanceId: snapshot.instanceId, revision,
      groupDefaults: { ...settings, duties: duties.trim() },
    } })) { edit(undefined); setSaved(revision + 1); }
  }
  return <Glass variant="frosted" radius={radius.lg} elevated={false}>
    <SettingsDisclosure label="群聊通用设置" adjacentChevron summary={draft ? '未保存' : undefined}>
      <View style={styles.editor}>
        <Text style={styles.note}>适用于所有支持群聊的平台。每个群单独保存上下文，只有同群已获准的成员共享。群聊设置不会自动授权新成员</Text>
        <Text style={styles.note}>{privacy}</Text>
        <GroupFields value={current} general locked={busy || stale} onChange={patch => { edit({ ...current, ...patch }); setSaved(undefined); }} />
        {!!error && <Text style={styles.error}>{error}</Text>}
        {saved === defaults.revision && <Text style={styles.online}>已保存</Text>}
        <View style={styles.actions}>
          {!!draft && <Button compact secondary label={stale ? '重新载入通用设置' : '放弃修改'} disabled={busy} onPress={() => edit(undefined)} />}
          <Button compact label="保存通用设置" disabled={busy || !draft || !!error} onPress={() => void save()} />
        </View>
      </View>
    </SettingsDisclosure>
  </Glass>;
}

function ClearGroup({ target, label, run, locked }: {
  label: string; target: { id: string; groupId: string; revision: number; instanceId: string }; run: Run; locked: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  const [step, setStep] = useState<'confirm' | 'done'>();
  async function clear() {
    if (locked || step !== 'confirm') return;
    setStep(undefined);
    if (await run({ method: 'clear-host-connection-history', input: { ...target, confirmed: true } })) setStep('done');
  }
  return step === 'confirm' ? <>
    <Text style={styles.note}>将清空「{label}」在 MiBo 主机上的会话记录和摘要，无法撤销。不影响平台原始消息、本群设置、文档、反馈或其他群</Text>
    <View style={styles.actions}>
      <Button compact secondary label="取消" disabled={locked} onPress={() => setStep(undefined)} />
      <Button compact secondary danger label="确认重置" disabled={locked} onPress={() => void clear()} />
    </View>
  </> : <>
    <Button compact secondary danger label="重置本群会话" disabled={locked} onPress={() => setStep('confirm')} />
    {step === 'done' && <Text style={styles.online}>已重置本群会话</Text>}
  </>;
}

type EditorProps = {
  defaults?: GroupDefaults;
  reviewClear?: boolean; channel: Channel; instanceId: string; run: Run; busy: boolean;
  expired: boolean; foreground: boolean; requestError: string; writing: boolean;
};

function QqOwnerStatus({ channel, foreground, refresh, busy }: {
  channel: Channel; foreground: boolean; refresh: () => void; busy: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  const pairing = channel.qqPairing;
  const [expiredAt, setExpiredAt] = useState<number>();
  useEffect(() => {
    if (!pairing || !foreground) return;
    const delay = pairing.expiresAt - Date.now();
    if (delay <= 0) return;
    const timer = setTimeout(() => setExpiredAt(pairing.expiresAt), delay);
    return () => clearTimeout(timer);
  }, [pairing?.expiresAt, foreground]);
  if (channel.ownerSenderId) return <Text style={styles.online}>已绑定本人 QQ</Text>;
  if (!channel.enabled || channel.status !== 'connected' || !foreground) return null;
  if (!pairing || pairing.expiresAt === expiredAt || pairing.expiresAt <= Date.now())
    return <View style={styles.row}>
      <Text style={styles.note}>{pairing ? '验证码已过期' : '暂无验证码'}</Text>
      <Button compact secondary label="刷新验证码" onPress={refresh} disabled={busy} />
    </View>;
  return <View style={styles.field}>
    <Text selectable style={styles.label}>{pairing.code}</Text>
    <Text style={styles.note}>用本人 QQ 私聊机器人，发送此验证码（1 分钟有效）</Text>
  </View>;
}

function ChannelEditor({ channel, defaults, reviewClear, instanceId, run, busy, expired, foreground, requestError, writing }: EditorProps) {
  const styles = useThemedStyles(makeStyles);
  const { colors, effectiveMode } = useTheme();
  const [selection, select] = useState(channel.groupChat?.lastGroupId ?? channel.groupChat?.knownGroupIds[0]);
  const [showGroups, setShowGroups] = useState(false);
  const [edit, setEdit] = useState<ChannelDraft>();
  const [saved, setSaved] = useState<number>();
  const [clearRevision, setClearRevision] = useState(reviewClear ? channel.revision : undefined);
  // A remote edit may change field definitions. Never bind a stale secret to a new plain-text field.
  const stale = !!edit && edit.revision !== channel.revision;
  const draft = !edit || stale ? editChannel(channel) : edit;
  const change = (partial: Partial<ChannelDraft>) => { setSaved(undefined); setEdit({ ...draft, ...partial }); };
  const result = channelPatch(instanceId, channel, edit ?? draft);
  const changed = 'patch' in result && result.changed;
  const { login, lastSenderId } = channel;
  const waiting = !!login && login.state !== 'error';
  const locked = busy || writing || waiting || stale;
  const ids = senderList(draft.senders);
  const ownerOnly = hasOwnerBinding(channel);
  const candidate = ownerCandidate(channel);
  const changingOwnerSetup = ownerOnly && (draft.clearSecrets.length > 0 || (channel.id === 'weixin' && !!draft.values.botToken?.trim()) ||
    channel.fields.some(f => !f.secret && (draft.values[f.key]?.trim() ?? '') !== (channel.values[f.key] ?? '')));
  const chat = channel.groupChat;
  const forwarding = draft.groupForwarding ?? channel.groupForwarding;
  const groups = draft.groups ?? chat?.groups ?? [];
  const options = [...new Set([...(chat?.knownGroupIds ?? []), ...(chat?.groups ?? []).map(g => g.groupId), ...groups.map(g => g.groupId)])];
  const groupId = selection && options.includes(selection) ? selection : options[0];
  const group = groups.find(g => g.groupId === groupId);
  const groupNames = new Map(Object.entries(chat?.groupNames ?? {}));
  const labelCounts = new Map<string, number>();
  for (const id of options) {
    const label = groupNames.get(id) ?? id;
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1);
  }
  function groupLabel(id: string) {
    const name = groupNames.get(id);
    return !name ? id : (labelCounts.get(name) ?? 0) > 1 ? name + ' · ' + id : name;
  }
  if (groupId && groupId !== selection) select(groupId);
  function editGroup(patch: Partial<GroupProfile> & GroupBehavior) {
    if (!groupId || locked) return;
    select(groupId);
    const next = { ...(group ?? { groupId, duties: '' }), ...patch };
    change({ groups: group ? groups.map(g => g.groupId === groupId ? next : g) : [...groups, next] });
  }
  const common = {
    editable: !locked, placeholderTextColor: colors.textMuted, keyboardAppearance: effectiveMode,
    autoCorrect: false, autoCapitalize: 'none', autoComplete: 'off', importantForAutofill: 'no',
  } as const;
  async function save() {
    if (busy || !changed || locked) return;
    Keyboard.dismiss();
    if (await run({ method: 'save-host-connection', input: result.patch })) {
      setEdit(undefined);
      setSaved(result.patch.revision + 1);
    }
  }

  function bind(ownerSenderId: string) {
    if (channel.id === 'qq' || locked || edit || channel.autoWake === undefined) return;
    if (ownerOnly && ownerSenderId && (channel.ownerSenderId || ownerSenderId !== candidate)) return;
    const previous = ownerOnly && !ownerSenderId ? channel.allowedSenders.filter(id => id !== channel.ownerSenderId) : channel.allowedSenders;
    const allowedSenders = [...new Set([...previous, ...(ownerSenderId ? [ownerSenderId] : [])])];
    if (allowedSenders.length > 128) return;
    setSaved(undefined);
    void run({ method: 'save-host-connection', input: {
      instanceId, id: channel.id, revision: channel.revision, enabled: channel.enabled || (channel.id === "weixin" && !!ownerSenderId && ownerSenderId === channel.pairingSenderId), ownerSenderId, allowedSenders, values: {},
    } });
  }
  function clearHistory() {
    if (locked || !channel.historyCount || clearRevision !== channel.revision) return;
    setClearRevision(undefined);
    void run({ method: 'clear-host-connection-history', input: {
      instanceId, id: channel.id, revision: channel.revision, confirmed: true,
    } });
  }
  return <View style={styles.editor}>
    <Text style={styles.note}>{channel.description}</Text>
    {channel.status === 'error' && <Text style={styles.error}>{channel.error || '请检查应用配置和平台权限'}</Text>}
    {channel.id === 'qq' && <QqOwnerStatus channel={channel} foreground={foreground}
      refresh={() => void run({ method: 'host-connections' })} busy={busy} />}
    {channel.id === 'weixin' && <WeixinLogin channel={channel} instanceId={instanceId}
      busy={busy} dirty={!!edit && (changed || 'error' in result)} expired={expired} run={run} foreground={foreground} />}
    <View style={styles.row}>
      <Text style={styles.label}>启用机器人</Text>
      <Switch accessibilityLabel={'启用' + channel.name + '机器人'} value={draft.enabled} disabled={locked}
        onValueChange={enabled => change({ enabled })} />
    </View>
    {channel.id === 'qq' && <Text style={styles.note}>在 QQ 开放平台的机器人开发设置中获取凭据</Text>}
    <ConnectionScreenshot key={channel.revision} channel={channel} draft={draft} disabled={locked} onFill={values => change({ values })} />
    {channel.fields.map(field => {
      const { key, secret, label } = field;
      const configured = secret && channel.configuredSecrets.includes(key);
      const clearing = draft.clearSecrets.includes(key);
      const fieldProps = {
        ...common, accessibilityLabel: label, editable: !locked && !clearing, style: styles.input,
        value: draft.values[key] ?? '', placeholder: clearing ? '保存后清除' : '请输入' + label,
        onChangeText: (value: string) => change({ values: { ...draft.values, [key]: value } }),
      };
      return <View style={styles.field} key={key}>
        <View style={styles.row}>
          <Text style={[styles.label, styles.grow]}>{label}{field.required ? '' : '（选填）'}</Text>
          {configured && <Button compact secondary danger={!clearing} label={clearing ? '撤销清除' : '清除'}
            disabled={locked} onPress={() => change({
              clearSecrets: clearing ? draft.clearSecrets.filter(k => k !== key) : [...draft.clearSecrets, key],
              values: { ...draft.values, [key]: '' },
            })} />}
        </View>
        {secret ? <CredentialInput {...fieldProps} configured={configured && !clearing} />
          : <TextInput {...fieldProps} />}
        {!!field.hint && <Text style={styles.note}>{field.hint}</Text>}
      </View>;
    })}
    {channel.id === 'qq' ? null : ownerOnly ? <View style={styles.field}>
      {changingOwnerSetup ? <Text style={styles.note}>保存更换机器人后，需重新绑定本人账号</Text>
        : channel.ownerSenderId ? <View style={styles.row}>
          <Text style={styles.label}>{`已绑定本人 ${channel.name}`}</Text>
          <Button compact secondary label="解除绑定" disabled={locked || !!edit} onPress={() => bind('')} />
        </View> : candidate ? <View style={styles.group}>
          <Text selectable style={styles.label}>待确认账号：{candidate}</Text>
          <Button compact tone="mist" label="确认是本人，接入主会话" disabled={locked || !!edit ||
            (!ids.includes(candidate) && ids.length >= 128)} onPress={() => bind(candidate)} />
        </View> : <Text style={styles.note}>{channel.id === "weixin" ? "用本人微信扫码；扫码已确认时，无需再发消息" : "启用后，用本人账号私聊机器人，在这里确认接入"}</Text>}
      {channel.groupMentionsOpen && !changingOwnerSetup && <Text style={styles.note}>群成员 @ 机器人即可互动，不用逐个授权</Text>}
    </View> : <View style={styles.field}>
      <View style={styles.row}>
        <Text style={styles.label}>允许的发送者</Text>
        {!!ids.length && <Button compact secondary label="清空名单" disabled={locked} onPress={() => change({ senders: '' })} />}
      </View>
      <TextInput {...common} multiline textAlignVertical="top" accessibilityLabel="允许的发送者 ID"
        style={[styles.input, styles.multiline]} value={draft.senders} placeholder="每行一个 ID，也可用逗号分隔"
        onChangeText={senders => change({ senders })} />
      {!ids.length && <Text style={styles.note}>启用后向机器人发送一条消息，核对下方自动出现的 ID。名单为空时不会回复</Text>}
      {channel.autoWake !== undefined && <Text style={styles.note}>仅绑定自己的账号，绑定后私聊可使用 MiBo 的记忆和工具。其他获准账号仅能收到独立回复</Text>}
      {!!channel.ownerSenderId && <View style={styles.group}>
        <Text selectable style={styles.online}>已接入主会话：{channel.ownerSenderId}</Text>
        <Button compact secondary label="解除本人绑定" disabled={locked || !!edit} onPress={() => bind('')} />
      </View>}
      {!!lastSenderId && <View key={lastSenderId} style={styles.group}>
        <Text selectable style={styles.label}>最近发送者：{lastSenderId}</Text>
        {channel.autoWake !== undefined && !channel.ownerSenderId && (channel.lastSenderDirect ?? !chat) && <Button compact tone="mist" label="这是我的账号，接入主会话"
          disabled={locked || !!edit || (!ids.includes(lastSenderId) && ids.length >= 128)} onPress={() => bind(lastSenderId)} />}
        {!ids.includes(lastSenderId) && <Button compact secondary label={channel.autoWake === undefined ? '核对后加入名单' : '仅加入普通名单'} disabled={locked}
          onPress={() => change({ senders: [...ids, lastSenderId].join('\n') })} />}
      </View>}
    </View>}
    {chat && channel.groupForwarding && forwarding && <View style={styles.archive}>
      <SettingsDisclosure label="转发到主会话" adjacentChevron
        toggle={{ value: forwarding.enabled, disabled: locked,
          onValueChange: enabled => change({ groupForwarding: { ...forwarding, enabled } }) }}>
        <View style={styles.group}>
          <Text style={styles.note}>以下列表中添加的内容会由模型识别后判断是否转发到主会话。没有规则时不转发。</Text>
          {forwarding.enabled && <>
            {forwarding.rules.map((rule, i) => <View key={i} style={styles.row}>
              <TextInput {...common} multiline textAlignVertical="top" style={[styles.input, styles.grow, styles.rule]}
                accessibilityLabel={'转发规则 ' + (i + 1)} value={rule} maxLength={groupForwardingLimits.length}
                placeholder="例如：群友反馈软件问题时，转发给我"
                onChangeText={text => change({ groupForwarding: { ...forwarding,
                  rules: forwarding.rules.map((v, j) => j === i ? text : v) } })} />
              <Button compact secondary label="删除" disabled={locked} onPress={() => {
                Keyboard.dismiss();
                change({ groupForwarding: { ...forwarding, rules: forwarding.rules.filter((_, j) => j !== i) } });
              }} />
            </View>)}
            <View style={styles.actions}>
              <Button compact secondary label="添加规则" disabled={locked || forwarding.rules.length >= groupForwardingLimits.rules}
                onPress={() => change({ groupForwarding: { ...forwarding, rules: [...forwarding.rules, ''] } })} />
            </View>
          </>}
        </View>
      </SettingsDisclosure>
    </View>}
    {chat && <View style={styles.archive}>
      <SettingsDisclosure label="平台专属设置" adjacentChevron summary="群聊">
      <View style={styles.group}>
      <Text style={styles.note}>{privacy}</Text>
      {groupPlatforms.has(channel.id) && <Text style={styles.note}>{groupPlatforms.get(channel.id)}</Text>}
      {!groupId ? <Text style={styles.note}>主机收到群消息后，这里会列出对应的群</Text> : <>
        <View style={styles.row}>
          <Text style={[styles.label, styles.grow]} selectable>{groupId === chat.lastGroupId ? '最近收到' : '当前群聊'} · {groupLabel(groupId)}</Text>
          {options.length > 1 && <Button secondary compact disabled={locked} label={showGroups ? '收起' : '切换群聊'}
            onPress={() => { Keyboard.dismiss(); setShowGroups(!showGroups); }} />}
        </View>
        {showGroups && <ScrollView nestedScrollEnabled style={styles.groupList}>
          {options.map(value => <Pressable key={value} disabled={locked} accessibilityRole="button" accessibilityLabel={groupLabel(value)}
            accessibilityState={{ selected: value === groupId }} onPress={() => { select(value); setShowGroups(false); }}>
            <Text style={[styles.groupOption, value === groupId && styles.online]}>{groupLabel(value)}</Text>
          </Pressable>)}
        </ScrollView>}
        <SettingsDisclosure key={groupId} label="本群单独设置" adjacentChevron summary={defaults && !hasGroupProfile(group) ? '沿用通用设置' : undefined}>
          <View style={styles.group}>
            {defaults && <Text style={styles.note}>只修改这个群，留空的项目沿用通用设置。保存后生效，不会改动允许名单</Text>}
            <GroupFields value={group ?? {}} defaults={defaults} qq={channel.id === 'qq'} locked={locked} onChange={editGroup} />
            {channel.id !== 'weixin' && chat.capabilities?.receiveAll && <>
              <View style={styles.row}>
                <View style={styles.grow}>
                  <Text style={styles.label}>接收普通群消息</Text>
                  <Text style={styles.note}>{channel.id === 'qq'
                    ? '请群主或管理员进入 QQ 群管理 → 群成员 → 机器人资料 → 右上角设置，把「机器人可获取的群聊消息范围」设为「获取群内全部消息」'
                    : channel.id === 'feishu' || channel.id === 'lark'
                      ? '在开放平台开通「获取群组中所有消息」（im:message.group_msg），并发布应用'
                      : '需先在平台后台开启接收群消息的权限'}</Text>
                </View>
                <Switch accessibilityLabel="接收普通群消息" value={group?.receiveMode === 'all'} disabled={locked}
                  onValueChange={enabled => editGroup(enabled ? { receiveMode: 'all' } : { receiveMode: 'mentions', replyMode: 'mentions' })} />
              </View>
              {chat.capabilities.modelReply && group?.receiveMode === 'all' && <View style={styles.row}>
                <View style={styles.grow}>
                  <Text style={styles.label}>让 MiBo 判断是否接话</Text>
                  <Text style={styles.note}>开启后 MiBo 会判断是否接话；关闭时只回复 @ MiBo 的群消息</Text>
                </View>
                <Switch accessibilityLabel="让 MiBo 判断是否接话" value={group?.replyMode === 'model'} disabled={locked}
                  onValueChange={enabled => editGroup({ replyMode: enabled ? 'model' : 'mentions' })} />
              </View>}
            </>}
            {hasGroupProfile(group) && <Button compact secondary label="本群恢复为通用设置" disabled={locked}
              onPress={() => editGroup({ duties: '', style: undefined })} />}
          </View>
        </SettingsDisclosure>
        {defaults && <ClearGroup key={JSON.stringify([channel.revision, groupId])} label={groupLabel(groupId)} locked={locked} run={run}
          target={{ instanceId, id: channel.id, groupId, revision: channel.revision }} />}
      </>}
      </View>
      </SettingsDisclosure>
    </View>}
    {channel.autoWake !== undefined && <View style={styles.row}>
      <View style={styles.grow}>
        <Text style={styles.label}>收到消息立即唤醒 MiBo</Text>
        {draft.autoWake === false && <Text style={styles.note}>已改为每分钟检查一次</Text>}
      </View>
      <Switch accessibilityLabel="收到消息立即唤醒 MiBo" value={draft.autoWake !== false} disabled={locked}
        onValueChange={autoWake => change({ autoWake })} />
    </View>}
    {!!channel.lastReceivedAt && <Text style={styles.note}>最近收到：{new Date(channel.lastReceivedAt).toLocaleString('zh-CN')}</Text>}
    {!!channel.lastReplyAt && <Text style={styles.note}>最近回复：{new Date(channel.lastReplyAt).toLocaleString('zh-CN')}</Text>}
    {!!requestError && <Text style={styles.error}>{requestError}</Text>}
    {'error' in result && <Text style={styles.error}>{result.error}</Text>}
    {saved === channel.revision && !edit && <Text accessibilityLiveRegion="polite" style={styles.online}>已保存</Text>}
    <View style={styles.actions}>
      {!!edit && <Button compact secondary label={stale ? '重新载入' : '取消'} disabled={busy} onPress={() => setEdit(undefined)} />}
      <Button compact tone="mist" label="保存" disabled={busy || locked || !changed} onPress={() => void save()} />
    </View>
    {channel.historyCount !== undefined && <View style={styles.archive}>
      <View style={styles.row}>
        <Text style={[styles.note, styles.grow]}>主机聊天记录 · {channel.historyCount} 条</Text>
        {clearRevision !== channel.revision && <Button compact secondary danger label="清除记录" disabled={locked || !channel.historyCount}
          onPress={() => setClearRevision(channel.revision)} />}
      </View>
      {clearRevision === channel.revision && <>
        <Text style={styles.note}>清除「{channel.name}」在 MiBo 主机上的聊天记录？无法撤销。平台原始聊天、MiBo 主会话和连接设置不变</Text>
        <View style={styles.actions}>
          <Button compact secondary label="保留记录" disabled={busy} onPress={() => setClearRevision(undefined)} />
          <Button compact secondary danger label="确认清除" disabled={locked || !channel.historyCount} onPress={clearHistory} />
        </View>
      </>}
    </View>}
  </View>;
}

function WeixinLogin({ channel, run, instanceId, busy, dirty, expired, foreground }:
  Omit<EditorProps, 'requestError' | 'writing'> & { dirty: boolean }) {
  const styles = useThemedStyles(makeStyles);
  const [confirmRevision, confirm] = useState<number>();
  const { login, revision, enabled } = channel;
  const content = !expired && foreground && login?.state === 'pending' ? login.qrContent : undefined;
  const qr = useMemo(() => content ? localQr(content) : undefined, [content]);
  const input = { instanceId, revision };
  const bound = channel.configuredSecrets.includes('botToken');
  if (!!login && login.state !== 'error') return <View style={styles.group}>
    {qr && <View style={styles.qr}>
      <Svg width="100%" height="100%" viewBox={'0 0 ' + qr.size + ' ' + qr.size} accessibilityLabel="微信登录二维码">
        <Rect x={0} y={0} width={qr.size} height={qr.size} fill="white" />
        <Path d={qr.path} fill="black" />
      </Svg>
    </View>}
    {!!login.error && <Text style={styles.error}>{login.error}</Text>}
    {login.state === 'pin_required' && !expired && foreground
      ? login.challengeId
        ? <WeixinPin key={JSON.stringify([login.loginId, login.challengeId])}
            challenge={{ ...input, loginId: login.loginId, challengeId: login.challengeId }} run={run} busy={busy} />
        : <Text style={styles.error}>未收到验证请求编号，请刷新后重试</Text>
      : <Text style={styles.note}>{expired ? '登录等待已超时，请刷新核对或取消后重试'
      : login.state === 'scanned' ? '已扫码，请在微信确认'
      : qr ? '用微信扫码并确认登录，请勿分享此码' : '未能显示登录码，请刷新或取消后重试'}</Text>}
    <Button compact secondary label="取消登录" disabled={busy} onPress={() => void run({ method: 'cancel-weixin-login', input: { ...input, loginId: login.loginId } })} />
  </View>;
  return <View style={styles.group}>
    <Text style={styles.note}>用微信扫码即可，授权页可能显示 OpenClaw，这是微信 iLink 的接入名称，无需另配 API Key</Text>
    {login?.state === 'error' && <Text style={styles.error}>{login.error || '登录失败，请重试'}</Text>}
    <Text style={styles.note}>{enabled ? '更换微信前，请先关闭机器人并保存'
      : dirty ? '扫码前请先保存或取消当前修改'
      : bound ? '凭据已保存。若未显示已接入主会话，可手动启用后核对本人账号；重新扫码会替换原账号'
      : '在微信确认扫码后，若返回本人账号，将直接接入主会话'}</Text>
    <View style={styles.actions}>
      {bound && confirmRevision === revision && <Button compact secondary label="取消" onPress={() => confirm(undefined)} />}
      <Button compact secondary disabled={busy || enabled || dirty}
        label={!bound ? '微信扫码登录' : confirmRevision === revision ? '确认更换并扫码' : '重新扫码'}
        onPress={() => {
          if (bound && confirmRevision !== revision) { confirm(revision); return; }
          confirm(undefined);
          void run({ method: 'begin-weixin-login', input });
        }} />
    </View>
  </View>;
}

function WeixinPin({ challenge, run, busy }: Pick<EditorProps, 'run' | 'busy'> & { challenge: PinChallenge }) {
  const styles = useThemedStyles(makeStyles);
  const { colors, effectiveMode } = useTheme();
  const [pin, setPin] = useState('');
  return <View style={styles.group}>
    <Text style={styles.label}>输入微信要求的验证码</Text>
    <TextInput accessibilityLabel="微信验证码" secureTextEntry style={styles.input} value={pin}
      placeholder="1 至 12 位数字" placeholderTextColor={colors.textMuted} keyboardAppearance={effectiveMode}
      keyboardType="number-pad" autoCapitalize="none" autoCorrect={false} autoComplete="off"
      importantForAutofill="no" editable={!busy} onChangeText={setPin} />
    <Button compact tone="mist" label="提交验证码" disabled={busy || !/^\d{1,12}$/.test(pin)}
      onPress={() => {
        Keyboard.dismiss();
        setPin('');
        void run({ method: 'submit-weixin-login-pin', input: { ...challenge, pin } });
      }} />
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  page: { paddingHorizontal: chatInset, paddingTop: space.s4, paddingBottom: space.s8, gap: space.s3 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s2 },
  groupList: { maxHeight: 180, backgroundColor: colors.inputField, borderRadius: radius.lg },
  groupOption: { padding: space.s3, fontSize: fontSize.sm, color: colors.textPrimary },
  tones: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.s2 },
  grow: { flex: 1 },
  group: { gap: space.s2 },
  title: { color: colors.textPrimary, fontSize: fontSize.title, fontWeight: '600' },
  label: { color: colors.textPrimary, fontSize: fontSize.body },
  note: { color: colors.textSecondary, fontSize: fontSize.sm, lineHeight: 20 },
  online: { color: colors.settingsConnected, fontSize: fontSize.sm },
  error: { color: colors.danger, fontSize: fontSize.sm, lineHeight: 20 },
  editor: { marginHorizontal: space.s2, marginBottom: space.s2, padding: space.s3, gap: space.s3,
    borderRadius: radius.lg, backgroundColor: colors.surfaceAlt },
  archive: { borderTopColor: colors.settingsDivider, borderTopWidth: StyleSheet.hairlineWidth, paddingTop: space.s3, gap: space.s2 },
  field: { gap: space.s2 },
  input: { backgroundColor: colors.inputField, color: colors.textPrimary, borderRadius: radius.lg, minHeight: 44,
    fontSize: fontSize.body, paddingHorizontal: space.s3, paddingVertical: space.s2 },
  multiline: { minHeight: 80, maxHeight: 180 },
  rule: { maxHeight: 150 },
  qr: { alignSelf: 'center', width: '100%', maxWidth: 240, aspectRatio: 1 },
});
