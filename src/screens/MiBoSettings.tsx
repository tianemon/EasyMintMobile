import { savedRemote } from '../mibo/remote-route';
import { MiBoNetworkRow } from './MiBoNetworkRow';
import { showDialog } from '../components/dialogs';
import { NeutralSwitch as Switch } from '../components/NeutralSwitch';
import {MiBoPlugins} from "./MiBoPlugins";
import { CredentialInput } from '../components/CredentialInput';
import { uiCopy } from '../components/ui-copy';
import type { MiBoStatus, MiBoHostRecovery } from "../mibo/types";
import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Keyboard, Linking, PermissionsAndroid, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Typography';
import { Glass } from '../components/Glass';
import { SettingsDisclosure } from '../components/SettingsDisclosure';
import { ChevronIcon } from '../components/icons';
import { Button } from '../components/Button';
import { MiBoAvatar } from '../components/MiBoAvatar';
import { MiBoMotionSetting } from '../components/MiBoAppearance';
import type { MiBoCredential } from '../mibo/credential-store';
import type { MintBotProfile, MintBotRoleSnapshot } from '../mibo/types';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, radius, space } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import MiBoLinkNative from '../../modules/mibo-link';
import Recorder from '../../modules/voice-recorder';
import { identityEdit, mayEditHostRole, mayEditHostSettings, roleEdit } from '../mibo/settings-edit';
import { Eye, EyeOff, Pencil } from "lucide-react-native";
import { MiBoHosts, MiBoSettingLabel } from './MiBoHosts';
import { MiBoLocalVoiceSettings } from './MiBoLocalVoiceSettings';
import { MiBoHostWebSettings } from './MiBoHostWebSettings';
import { modelKeyChange, type HostModelProviders } from '../mibo/host-model-settings';

import { habitLabels, toggleHabit, editCharacter, maintenanceState, type Avatar,
  type InteractionEdit, type InteractionSettings, type InteractionSnapshot } from '../mibo/interaction';

type MemoryDocument = { file: string; content: string; hash: string };

const STYLE_LABELS: Record<MintBotProfile['style'], string> = {
  maid: '女仆', energy: '活力', overtime: '加班', builder: '工匠', teacher: '老师', catgirl: '猫娘', 'catgirl-nap': '小憩',
};
const THINKING_LABELS: Record<string, string> = { off: '关闭', low: '轻度', medium: '中度', high: '深度' };

type MiBoSettingsProps = {
  features: (query: string, empty: boolean) => React.ReactNode;
  rpc: <T>(method: string, args?: unknown[]) => Promise<T> | undefined;
  rpcForHost: <T>(instanceId: string | undefined, method: string, args?: unknown[]) => Promise<T> | undefined;
  revision: number;
  settingsRevision: number;
  embedded?: boolean;
  /** 主机列表（原「主机」段并入这里） */
  hosts: MiBoCredential[];
  activeHostId?: string;
  hostStatus?: MiBoStatus;
  recovery?:MiBoHostRecovery;
  restartingService?:boolean;
  onRestartService?:()=>Promise<void>;
  onScanHost: () => void;
  onSwitchHost: (instanceId: string) => void;
  onRemoveHost: (instanceId: string) => void;
  /** 连接诊断（聊天页只说「发不出去」，具体原因在这里给）；与设置页自身的错误合成一条 */
  connectionError?: string;
};

export function MiBoSettings(props: MiBoSettingsProps) {
  return <HostSettings key={props.activeHostId ?? 'unpaired'} {...props} />;
}
function HostSettings({ features, rpc, rpcForHost, revision, settingsRevision, hosts, activeHostId, hostStatus, onScanHost, onSwitchHost, onRemoveHost, connectionError, embedded, recovery, restartingService, onRestartService }: MiBoSettingsProps) {
  const styles = useThemedStyles(makeStyles);
  const { colors, effectiveMode } = useTheme();
  const [profile, setProfile] = useState<MintBotProfile>();
  const [role, setRole] = useState<MintBotRoleSnapshot>();
  const [providers, setProviders] = useState<HostModelProviders>();
  const [modelEdit, setModelEdit] = useState<{ base: HostModelProviders; id: string; key: string }>();
  const [modelSaving, setModelSaving] = useState(false);
  const modelSavingRef = useRef(false);
  const [modelNote, setModelNote] = useState("");
  const [memory, setMemory] = useState<MemoryDocument>();
  const [draft, setDraft] = useState('');
  const [editingMemory, setEditingMemory] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  /** 编辑态与已落盘内容放 ref：load 的依赖必须稳定，否则一进编辑就重拉四个接口 */
  const editingRef = useRef(false);
  const savedContentRef = useRef('');
  const memoryBaseHash = useRef('');
  const loadSequence = useRef(0);
  const phone = hosts.find(host => host.instanceId === activeHostId);
  const manage = mayEditHostSettings(hostStatus, activeHostId);
  const canEditRole = mayEditHostRole(hostStatus, activeHostId);
  const [identity, editIdentity] = useState<{ base: MintBotProfile; name: string }>();
  const [persona, editPersona] = useState<{ base: MintBotRoleSnapshot; rules: string }>();
  const [savingPart, setSavingPart] = useState<'identity' | 'role'>();
  const [editError, setEditError] = useState('');
  async function savePart(part: 'identity' | 'role') {
    if (savingPart || !(part === 'identity' ? manage : canEditRole)) return;
    setSavingPart(part); setEditError('');
    try {
      if (part === 'identity' && identity) {
        const changes = identityEdit(identity.base, identity.name, identity.base.style);
        if (Object.keys(changes).length) {
          const saved = await rpc<MintBotProfile>('save-profile', [changes]);
          if (!saved) throw new Error('未连接 MiBo，修改未保存');
          ++loadSequence.current; setProfile(saved);
        }
        editIdentity(undefined);
      } else if (part === 'role' && persona) {
        const saved = await rpcForHost<MintBotRoleSnapshot>(activeHostId,'save-role-settings', [roleEdit(persona.base, persona.rules)]);
        if (!saved) throw new Error('未连接 MiBo，修改未保存');
        ++loadSequence.current; setRole(saved); editPersona(undefined);
      }
      void load();
    } catch (reason) { setEditError(reason instanceof Error ? reason.message : String(reason)); void load(); }
    finally { setSavingPart(undefined); }
  }
  const action = (label: string, press: () => void, disabled = false) => <Button compact secondary disabled={disabled} label={label} onPress={press} />;
  const load = useCallback(async () => {
    if (!rpc) return;
    const seq = ++loadSequence.current;
    try {
      const [nextProfile, nextRole, nextProviders, nextMemory] = await Promise.all([
        rpc<MintBotProfile>('profile'),
        rpc<MintBotRoleSnapshot>('role-settings'),
        rpc<HostModelProviders>('providers'),
        rpc<MemoryDocument>('read-memory'),
      ]);
      if (seq !== loadSequence.current) return;
      if (nextProfile) setProfile(nextProfile);
      if (nextRole) setRole(nextRole);
      if (nextProviders) setProviders(nextProviders);
      setMemory(nextMemory);
      savedContentRef.current = nextMemory?.content ?? '';
      // 只有不在编辑态时才回填：否则一次刷新会把用户正在改的内容冲掉
      if (!editingRef.current) setDraft(savedContentRef.current);
      setError('');
    } catch (reason) {
      if (seq === loadSequence.current) setError(reason instanceof Error ? reason.message : String(reason));
    }
  }, [rpc]);

  async function saveModelKey() {
    if (!modelEdit || !manage || !activeHostId || modelSavingRef.current) return;
    modelSavingRef.current = true; setModelSaving(true); setModelNote("");
    try {
      const patch = modelKeyChange(modelEdit.base, modelEdit.id, modelEdit.key);
      const saved = await rpcForHost<HostModelProviders>(activeHostId, "save-providers", [patch]);
      if (!saved) throw new Error("主机已切换，未确认保存");
      ++loadSequence.current;
      setProviders(saved); setModelEdit(undefined); setModelNote("模型 API Key 已保存");
    } catch (reason) {
      setModelNote(reason instanceof Error ? reason.message : "模型 API Key 保存失败");
    } finally {
      modelSavingRef.current = false; setModelSaving(false);
    }
  }

  useEffect(() => { void load(); return () => { ++loadSequence.current; }; }, [load, revision]);

  const saveMemory = useCallback(async () => {
    if (!rpc || !memory || draft === memory.content) return;
    setSaving(true);
    try {
      const saved = await rpc<MemoryDocument>('save-memory', [{ content: draft, hash: memoryBaseHash.current }]);
      if (!saved) throw new Error('未连接 MiBo，记忆未保存');
      ++loadSequence.current; setMemory(saved); savedContentRef.current = saved.content;
      editingRef.current = false;
      setEditingMemory(false);
      setError('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally { setSaving(false); }
  }, [rpc, memory, draft]);

  const dirty = !!memory && draft !== memory.content;

  const Container = embedded ? View : ScrollView;
  const containerProps = embedded ? { style: styles.content } : {
    style: styles.scroll, contentContainerStyle: styles.content,
    keyboardShouldPersistTaps: 'handled' as const, showsVerticalScrollIndicator: false,
  };
  const conflict = !!(canEditRole && persona && role && role.revision !== persona.base.revision);
  const [remoteKnown, setRemoteKnown]=useState<string>();
  useEffect(()=>{
    if(Platform.OS!=='android' || !phone)return;
    let current=true;
    void savedRemote(phone).then(saved=>{if(current)setRemoteKnown(saved?phone.deviceId:undefined);});
    return ()=>{current=false;};
  },[phone,hostStatus?.remoteAccess?.revision]);
  const hostCard = <>
      <Text style={styles.groupLabel}>MiBo 主机</Text>
      <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
        {hostStatus?.hostRuntime && <View style={styles.row}>
          <Text style={styles.rowLabel}>部署方式</Text>
          <Text style={styles.rowValue}>{[
            hostStatus.hostRuntime.deploymentMode === 'cloud' ? '云服务器'
              : hostStatus.hostRuntime.deploymentMode === 'lan' ? '局域网服务器'
              : hostStatus.hostRuntime.deploymentMode === 'local' ? '本机部署' : '未标明',
            hostStatus.hostRuntime.host?.hostname,
          ].filter(Boolean).join(' · ')}</Text>
        </View>}
        {recovery&&recovery.instanceId===activeHostId&&<View style={styles.row}>
          <Text style={styles.rowLabel}>{recovery.workerState==='stopped'?'MiBo 服务未运行':recovery.workerState==='failed'?'MiBo 服务未能启动':recovery.workerState==='starting'?'MiBo 正在启动':'正在连接 MiBo'}</Text>
          {(recovery.canRestart||restartingService)&&onRestartService&&<Button compact secondary
            disabled={restartingService||!recovery.canRestart} label={restartingService?'正在启动 MiBo':'重启 MiBo 服务'} onPress={()=>void onRestartService()}/>}
        </View>}
        {Platform.OS==='android' && phone && (hostStatus?.remoteAccess?.version===1 || remoteKnown===phone.deviceId) &&
          <MiBoNetworkRow key={phone.deviceId} device={phone.deviceId} offline={!hostStatus} remote={!!hostStatus?.remoteRoute} />}
        <MiBoHosts links={hosts} activeId={activeHostId} onSwitch={onSwitchHost} onRemove={onRemoveHost} onScan={onScanHost} />
      </Glass>
  </>;
  return (
    <Container {...containerProps}>
      {!!(error || connectionError) && <Text style={styles.error}>{uiCopy((error || connectionError) ?? "")}</Text>}

      {!!editError && <Text accessibilityRole="alert" style={styles.error}>{uiCopy(editError)}</Text>}
      {hostCard}
      {!!activeHostId && <>
        <Text style={styles.groupLabel}>个性化</Text>
        <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
          {identity && manage && profile ? <View style={styles.roleEditor}>
            <Text style={styles.rowLabel}>MiBo 昵称</Text>
            <TextInput autoFocus accessibilityLabel="MiBo 昵称" maxLength={60} value={identity.name}
              onChangeText={name => editIdentity({ ...identity, name })} editable={!savingPart} style={styles.field} />
            <View style={styles.actions}>{action('取消', () => { editIdentity(undefined); setEditError(''); }, !!savingPart)}
              <Button compact tone="mist" label={savingPart === 'identity' ? '保存中…' : '保存'}
                onPress={() => void savePart('identity')} disabled={!!savingPart || !identity.name.trim()}/></View>
          </View> : <Pressable accessibilityRole="button" disabled={!manage || !profile}
            accessibilityLabel={manage && profile ? '编辑昵称，'+profile.name : profile?.name ?? 'MiBo'}
            style={({pressed})=>[styles.identity,pressed&&styles.pressed]}
            onPress={()=>{if(profile && manage){setEditError('');editIdentity({base:profile,name:profile.name});}}}>
            <MiBoAvatar size={44} />
            <Text numberOfLines={1} style={[styles.title,styles.identityText]}>{profile?.name ?? 'MiBo'}</Text>
            {manage && profile && <Pencil size={17} strokeWidth={1.8} color={colors.textSecondary}/>}
          </Pressable>}
          {phone && <MiBoMotionSetting key={phone.deviceId} deviceId={phone.deviceId} />}
          {!manage && !!profile && <Text style={styles.settingsHint}>{hostStatus ? '此设备仅可查看昵称' : '连接主机后，根据设备权限显示编辑选项'}</Text>}

          {manage && activeHostId && <>
            <BackgroundPersonalization rpc={rpcForHost} host={activeHostId} revision={settingsRevision} />

            {profile && <SettingsDisclosure label="称呼与相处偏好">
              <InteractionPanel rpc={rpcForHost} host={activeHostId} style={profile.style} settingsRevision={settingsRevision} />
            </SettingsDisclosure>}

          </>}
          {persona ? <View style={styles.roleEditor}>
            <Text style={styles.rowLabel}>工作规则</Text>
            <TextInput accessibilityLabel="工作规则" multiline editable={canEditRole && !savingPart} value={persona.rules}
              style={styles.roleInput} placeholder="MiBo 做事时要遵循的规则" placeholderTextColor={colors.textMuted}
              keyboardAppearance={effectiveMode} onChangeText={rules => editPersona({ ...persona, rules })} />
            {conflict && <Text accessibilityRole="alert" style={styles.error}>其他设备已修改设置，取消后重新打开可查看新版</Text>}
            <View style={styles.actions}>
              <Button compact secondary label={canEditRole ? '取消' : '收起'} disabled={!!savingPart}
                onPress={() => { Keyboard.dismiss(); editPersona(undefined); setEditError(''); }} />
              {canEditRole && <Button compact tone="mist" label={savingPart === 'role' ? '保存中…' : '保存'} disabled={!!savingPart || conflict}
                onPress={() => { Keyboard.dismiss(); void savePart('role'); }} />}
            </View>
          </View> : <Pressable accessibilityRole="button" disabled={!role} accessibilityState={{ disabled: !role }}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]} onPress={() => {
              if (!role) return;
              setEditError('');
              editPersona({ base: role, rules: role.rules });
            }}>
            <Text style={styles.rowLabel}>工作规则</Text>
            {!role ? <Text style={styles.rowValue}>未载入</Text> : <ChevronIcon color={colors.textSecondary} size={15} />}
          </Pressable>}

          {editingMemory ? (
              <>
                <Text style={[styles.rowLabel,styles.memoryTitle]}>记忆</Text>
                <TextInput accessibilityLabel="MiBo 的记忆内容" editable={!saving} value={draft} onChangeText={setDraft} multiline
                  style={styles.memoryInput} placeholder="MiBo 的记忆内容"
                  placeholderTextColor={colors.textMuted} keyboardAppearance={effectiveMode} />
                <View style={styles.memoryActions}>
                  <Button compact secondary label="取消" disabled={saving}
                    onPress={() => { setDraft(savedContentRef.current); editingRef.current = false; setEditingMemory(false); }} />
                  <Button compact label={saving ? '保存中…' : '保存'} disabled={!dirty || saving} onPress={() => void saveMemory()} />
                </View>
              </>
            ) : (
              <Pressable accessibilityRole="button" accessibilityLabel="编辑记忆" disabled={!memory}
                style={({pressed})=>[styles.row,pressed&&styles.pressed]}
                onPress={() => { if (!memory) return; memoryBaseHash.current = memory.hash; editingRef.current = true; setEditingMemory(true); }}>
                <Text style={styles.rowLabel}>记忆</Text>
                {!memory ? <Text style={styles.rowValue}>未载入</Text> : <ChevronIcon size={15} color={colors.textSecondary}/>}
              </Pressable>
          )}
        </Glass>
      </>}

      {Platform.OS === 'android' && <NotificationSettings host={hosts.find(item => item.instanceId === activeHostId)} />}

      <Text style={styles.groupLabel}>通话设置</Text>
      <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
        <MiBoLocalVoiceSettings />
      </Glass>
      {!!activeHostId && <>
        <Text style={styles.groupLabel}>模型与服务</Text>
        <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>

          <SettingsDisclosure label="文本模型" summary={[profile?.model?.provider, profile?.model?.id].filter(Boolean).join(" · ")}>
            {profile && <View style={styles.row}>
              <Text style={styles.rowLabel}>思考程度</Text>
              <Text style={styles.rowValue}>{THINKING_LABELS[profile.chatThinking ?? 'low'] ?? profile.chatThinking ?? '低'}</Text>
            </View>}
            {!Object.keys(providers?.configs ?? {}).length && <View style={styles.row}><Text style={styles.rowLabel}>{providers ? '未配置' : '未载入模型'}</Text></View>}
            {Object.entries(providers?.configs ?? {}).map(([id, provider]) => (
              <View key={id}>

                <View style={styles.row}>
                  <Text numberOfLines={1} style={styles.rowLabel}>{provider.name ?? id}</Text>
                  <Text numberOfLines={1} style={styles.rowValue}>{provider.model || '—'}</Text>
                </View>
                {providers && manage && provider.authType !== "oauth" && <View style={styles.editor}>
                  {modelEdit?.id === id ? <>
                    <CredentialInput configured={!!provider.keyConfigured} value={modelEdit.key} onChangeText={key => setModelEdit({ ...modelEdit, key })}
                      style={[styles.field, styles.keyField]} placeholderTextColor={colors.textMuted} accessibilityLabel={(provider.name ?? id) + " API Key"}
                      placeholder="输入新的 API Key" autoCapitalize="none"
                      autoCorrect={false} maxLength={512} editable={!modelSaving} />
                    <View style={styles.actions}>
                      {action("取消", () => { setModelEdit(undefined); setModelNote(""); }, modelSaving)}
                      {action(modelSaving ? "保存中…" : "保存", () => void saveModelKey(), modelSaving || !modelEdit.key.trim())}
                    </View>
                  </> : action(provider.keyConfigured ? "更换 API Key" : "设置 API Key",
                    () => { setModelEdit({ base: providers, id, key: "" }); setModelNote(""); }, modelSaving)}
                </View>}
              </View>
            ))}
            {!!modelNote && <Text accessibilityLiveRegion="polite" style={styles.settingsHint}>{uiCopy(modelNote)}</Text>}
          </SettingsDisclosure>

          {manage&&<MiBoPlugins features={features} id={activeHostId} revision={settingsRevision} rpc={rpcForHost}/>}
          <SettingsDisclosure label="联网服务">
            <MiBoHostWebSettings rpcForHost={rpcForHost} instanceId={activeHostId} manage={manage} />
          </SettingsDisclosure>
        </Glass>
      </>}
    </Container>
  );
}

const MESSAGE_NOTIFICATION_DESCRIPTION = '可在通知栏收到消息提醒';

const STATUS: Record<string, string> = {
  connecting: '正在连接主机', reconnecting: '正在重连主机',
  unauthorized: '已解除配对或主机版本不支持', disabled: '主机未开启后台通知',
  certificate: '证书校验失败', invalid: '配对信息无效', paused: '已开启，暂未连接',
};

function NotificationSettings({ host }: { host?: MiBoCredential }) {
  const styles = useThemedStyles(makeStyles);
  const [allowed, setAllowed] = useState<boolean | undefined>();
  const openSettings = () => void MiBoLinkNative.openNotificationSettings()
    .catch(() => Linking.openSettings())
    .catch(() => showDialog('无法打开设置', '请在系统设置中找到 EasyMint 的通知权限'));
  useEffect(() => {
    let alive = true;
    const refresh = () => void MiBoLinkNative.notificationsAllowed()
      .then(value => { if (alive) setAllowed(value); }).catch(() => {});
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') refresh(); });
    refresh();
    return () => { alive = false; subscription.remove(); };
  }, []);
  const requirePermission = async () => {
    let enabled = await MiBoLinkNative.notificationsAllowed();
    if (!enabled && Number(Platform.Version) >= 33) {
      await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS);
      enabled = await MiBoLinkNative.notificationsAllowed();
    }
    setAllowed(enabled);
    if (!enabled) {
      showDialog('通知权限未开启', '请在系统设置中允许 EasyMint 发送通知', [
        { text: '取消', style: 'cancel' }, { text: '打开设置', onPress: openSettings },
      ]);
    }
    return enabled;
  };
  return <>
    <Text style={styles.groupLabel}>通知与后台</Text>
    <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
      {allowed === false && <View style={styles.row}>
        <Text style={styles.rowLabel}>系统通知已关闭</Text>
        <Button compact secondary label="打开设置" onPress={openSettings} />
      </View>}
      <BackgroundNotifications host={host} requirePermission={requirePermission} />
      <BackgroundCalls requirePermission={requirePermission} />
    </Glass>
  </>;
}

function BackgroundNotifications({ host, requirePermission }: {
  host?: MiBoCredential; requirePermission: () => Promise<boolean>;
}) {
  const styles = useThemedStyles(makeStyles);
  const [listener, setListener] = useState<{ instanceId: string | null; state: string }>({ instanceId: null, state: 'off' });
  const [hint, setHint] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    const refresh = () => void MiBoLinkNative.backgroundNotificationsState()
      .then(next => { if (alive) setListener(next); }).catch(() => {});
    refresh();
    const timer = setInterval(refresh, 1_000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  const same = !!host && listener.instanceId === host.instanceId;
  const run = async (action: 'enable' | 'disable') => {
    setBusy(true);
    setHint('');
    try {
      if (action === 'enable') {
        if (!host || !(await requirePermission())) return;
        await MiBoLinkNative.enableBackgroundNotifications(host.url, host.instanceId, host.credential, host.fingerprint, await savedRemote(host),host.deviceId);
      } else {
        await MiBoLinkNative.disableBackgroundNotifications(null);
      }
    } catch (error) {
      setHint(error instanceof Error ? error.message : '后台通知设置失败');
    } finally { setBusy(false); }
  };
  const status = !host && !listener.instanceId ? '请先连接 MiBo 主机'
    : listener.instanceId && !same ? '正在监听另一台主机'
    : listener.state === 'off' || listener.state === 'connected' || listener.state === 'permission'
      ? '' : STATUS[listener.state] ?? listener.state;
  return <>
    <View style={styles.row}>
      <MiBoSettingLabel title="后台接收消息" detail={MESSAGE_NOTIFICATION_DESCRIPTION} />
      <Switch accessibilityLabel="后台接收消息" value={!!listener.instanceId}
        disabled={busy || (!host && !listener.instanceId)}
        onValueChange={next => void run(next ? 'enable' : 'disable')} />
    </View>
    {!!status && <Text style={styles.settingsHint}>{uiCopy(status)}</Text>}
    {same && listener.state === 'paused' && <View style={styles.editor}>
      <Button compact secondary disabled={busy} label="重新连接" onPress={() => void run('enable')} />
    </View>}
    {!!listener.instanceId && !same && !!host && <View style={styles.editor}>
      <Button compact secondary disabled={busy} label="切换到当前主机" onPress={() => void run('enable')} />
    </View>}
    {!!hint && <Text accessibilityLiveRegion="polite" style={styles.settingsHint}>{uiCopy(hint)}</Text>}
  </>;
}

function BackgroundCalls({ requirePermission }: { requirePermission: () => Promise<boolean> }) {
  const styles = useThemedStyles(makeStyles);
  const [enabled, setEnabled] = useState<boolean | undefined>();
  const [busy, setBusy] = useState(false);
  const [hint, setHint] = useState('');
  useEffect(() => {
    let alive = true;
    void Recorder.backgroundCallEnabled().then(value => { if (alive) setEnabled(value); })
      .catch(() => { if (alive) setHint('无法读取后台通话设置'); });
    return () => { alive = false; };
  }, []);
  const change = async (next: boolean) => {
    setBusy(true);
    setHint('');
    try {
      if (next && !(await requirePermission())) return;
      await Recorder.setBackgroundCallEnabled(next);
      setEnabled(next);
    } catch {
      setHint('未能保存后台通话设置');
    } finally { setBusy(false); }
  };
  return <>
    <View style={styles.row}>
      <MiBoSettingLabel title="后台通话" detail="锁屏或切到其他应用时，也能继续通话" />
      <Switch accessibilityLabel="后台通话" value={enabled === true}
        disabled={busy || enabled === undefined} onValueChange={next => void change(next)} />
    </View>
    {!!hint && <Text accessibilityLiveRegion="polite" style={styles.settingsHint}>{uiCopy(hint)}</Text>}
  </>;
}

type HostControls = {rpc:MiBoSettingsProps['rpcForHost'];host:string};
function BackgroundPersonalization({rpc,host,revision}:HostControls & {revision:number}) {
  const styles=useThemedStyles(makeStyles);
  const [state,setState]=useState<ReturnType<typeof maintenanceState>>();
  const [busy,setBusy]=useState(false);
  const [failed,setFailed]=useState(false);
  const [writeFailed,setWriteFailed]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    if(busy)return;
    let live=true;
    void Promise.resolve(rpc<MiBoStatus>(host,'background-personalization')).then(response=>{
      if(!live)return;
      if(!response)throw new Error();
      setState(maintenanceState(response));setFailed(false);
    }).catch(()=>{if(live)setFailed(true);});
    return ()=>{live=false;};
  },[rpc,host,revision,retry,busy]);
  async function toggle(enabled:boolean){
    setBusy(true);setWriteFailed(false);
    try{
      const response=await rpc<MiBoStatus>(host,'background-personalization',[enabled]);
      if(!response)throw new Error();
      setState(maintenanceState(response,enabled));setFailed(false);
    }catch{setWriteFailed(true);}
    finally{setBusy(false);}
  }
  return <View>
    <View style={styles.row}>
      <MiBoSettingLabel title="后台个性化" detail="有新聊天时，主机会在后台整理记忆，并更新已开启自由成长的形象。所有连接这台主机的设备共用此设置。调用模型可能产生费用。"/>
      <Switch accessibilityLabel="后台个性化" value={!!state?.configured}
        disabled={busy||failed||!state||(!state.memoryEnabled&&!state.configured)} onValueChange={enabled=>void toggle(enabled)}/>
    </View>
    {state&&!state.memoryEnabled&&<Text style={styles.settingsHint}>主机关闭了记忆，后台整理已暂停。</Text>}
    {writeFailed&&<Text style={styles.error}>未能确认更改，请核对主机当前开关。</Text>}
    {failed&&<Button compact secondary label="无法确认设置，重新读取" onPress={()=>setRetry(n=>n+1)}/>}
  </View>;
}

function InteractionPanel({rpc,host,style,settingsRevision}:HostControls & {style:MintBotProfile['style'];settingsRevision:number}) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const avatar:Avatar=style==='catgirl-nap'?'catgirl':style;
  const [saved, setSaved] = useState<InteractionSnapshot>();
  const [draft, setDraft] = useState<InteractionSettings>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [reveal, setReveal] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    if (!reveal) return;
    const timer = setTimeout(() => setReveal(false), 7000);
    const change = AppState.addEventListener('change', state => { if (state !== 'active') setReveal(false); });
    return () => { clearTimeout(timer); change.remove(); };
  }, [reveal]);
  const dirty=JSON.stringify(draft)!==JSON.stringify(saved?.settings);
  const [reload,setReload]=useState(0);
  const adopt=(next:InteractionSnapshot)=>{
    setSaved(next); setDraft(next.settings); setReveal(false); setError(false);
  };
  useEffect(()=>{
    if(busy||dirty)return;
    let active=true;
    void Promise.resolve(rpc<InteractionSnapshot>(host,'persona-settings')).then(next=>{
      if(active)next?.bases && Array.isArray(next.unavailable) ? adopt(next) : setError(true);
    },()=>{if(active)setError(true);});
    return ()=>{active=false;};
  },[host,rpc,reload,settingsRevision,busy,dirty]);
  async function apply(edit: InteractionEdit) {
    if (busy) return;
    Keyboard.dismiss(); setBusy(true); setError(false); setNotice('');
    try {
      const result = await rpc<InteractionSnapshot>(host, 'save-persona-settings', [edit]);
      if (!result) throw new Error();
      adopt(result);
      setNotice('已保存到当前主机');
    } catch { setError(true); }
    finally { setBusy(false); }
  }
  if(error&&!draft)return <Button compact secondary label="无法读取，重试" onPress={()=>setReload(n=>n+1)}/>;
  if (!saved || !draft) return <Text style={styles.settingsHint}>正在载入…</Text>;
  const {revision}=saved;
  const character=draft.characters?.[avatar];
  return <View style={styles.editor}>
    {error&&<View>
      <Text style={styles.error}>无法同步，草稿已保留。可重试或放弃草稿并载入主机设置。</Text>
      <Button compact secondary label="重新载入" onPress={()=>{setDraft(saved.settings);setReload(n=>n+1);}}/>
    </View>}
    <MiBoSettingLabel title="希望 MiBo 怎么称呼你" detail="保存后，MiBo 可以在管理设备的私人聊天和通话中这样称呼你，不用于群聊、代写或通知。留空并保存可取消。"/>
    <View style={styles.address}>
      <TextInput style={[styles.field,styles.identityText]} placeholder="输入称呼（选填）" accessibilityLabel="私下的称呼"
        placeholderTextColor={colors.textMuted} secureTextEntry={!reveal} autoComplete="off" autoCorrect={false}
        editable={!busy} maxLength={28} value={draft.privateName}
        onChangeText={privateName => { if (!privateName) setReveal(false); setDraft({ ...draft, privateName }); }} />
      <Pressable accessibilityRole="button" accessibilityLabel={reveal ? '隐藏称呼' : '显示称呼'} disabled={!draft.privateName}
        style={({pressed})=>[styles.eye,pressed&&styles.pressed]} onPress={()=>setReveal(!reveal)}>
        {reveal ? <EyeOff size={18} color={colors.textSecondary}/> : <Eye size={18} color={colors.textSecondary}/>}
      </Pressable>
    </View>
    <Text style={styles.rowLabel}>{STYLE_LABELS[avatar]}的个性</Text>
    {saved.unavailable.includes(avatar)?<Text style={styles.error}>当前形象档案暂时无法读取</Text>:<>
      {character?.mode==='detailed'||character?.baseOnly&&character.description?
        <Text style={styles.subtitle}>{character.baseOnly?'已暂停手动定制':'详细定制'} · 请在电脑端编辑分项和模式</Text>:
        <TextInput accessibilityLabel="自由编辑" multiline maxLength={2000} editable={!busy} style={styles.roleInput}
          placeholder="用自己的话描述整体个性" value={character?.description??''}
          onChangeText={description=>setDraft(editCharacter(draft,avatar,{description}))}/>}
      <View style={[styles.row,styles.flush]}>
        <MiBoSettingLabel title="自由成长" detail="允许当前形象根据相处经历逐渐调整个性。后台整理还需要开启「后台个性化」。"/>
        <Switch accessibilityLabel="自由成长" disabled={busy} value={!!character?.enabled&&character.growing}
          onValueChange={growing=>setDraft(editCharacter(draft,avatar,{growing}))}/>
      </View>
      {!!character?.growthText&&<Text style={styles.memoryPreview}>{character.growthText}</Text>}
    </>}
    {([
      ['工作时', ['brief', 'quiet']],
      ['私下闲聊', ['playful']],
      ['日常交流', ['own_mistakes', 'listen']],
    ] as const).map(([label, options]) => <View key={label}>
      <Text style={styles.subtitle}>{label}</Text>
      {options.map(h => <View key={h} style={[styles.row,styles.flush]}>
      <Text style={styles.rowLabel}>{habitLabels[h]}</Text>
      <Switch accessibilityLabel={habitLabels[h]} value={draft.habits.includes(h)}
        disabled={busy} onValueChange={() => setDraft(toggleHabit(draft, h))} />
      </View>)}
    </View>)}
    {!dirty && !!notice && <Text style={styles.subtitle}>{notice}</Text>}
    <View style={styles.actions}>
      <Button compact label="保存到主机" disabled={busy||!dirty} onPress={() => void apply({ action: 'save', revision, settings: draft })} />
    </View>
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  scroll: { flex: 1 },
  editor: { paddingHorizontal: space.s4, paddingBottom: space.s3, gap: space.s2 },
  field: { minHeight: 42, padding: space.s2, borderRadius: radius.lg, color: colors.textPrimary, backgroundColor: colors.surfaceAlt },
  keyField: { backgroundColor: colors.settingsKeyBg },
  roleEditor: { padding: space.s4, gap: space.s2 },
  pressed: { backgroundColor: colors.inputField },
  roleInput: { minHeight: 100, maxHeight: 250, textAlignVertical: 'top', padding: space.s3, borderRadius: radius.lg,
    backgroundColor: colors.surfaceAlt, color: colors.textPrimary, fontSize: fontSize.body, lineHeight: 22 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 },
  choice: { alignItems: 'center', padding: 5, borderRadius: radius.lg },
  selected: { backgroundColor: colors.selectedRowBg },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.s2, paddingVertical: space.s2 },
  content: { paddingHorizontal: chatInset, paddingTop: 2, paddingBottom: 32 },
  groupLabel: {
    paddingLeft: space.s4, paddingTop: 20, paddingBottom: 8,
    fontSize: fontSize.sm, fontWeight: '600', color: colors.textSecondary,
  },
  card: { overflow: 'hidden' },
  identity: { flexDirection: 'row', alignItems: 'center', gap: space.s3, padding: space.s4 },
  identityText: { flex: 1, minWidth: 0, gap: 3 },
  title: { color: colors.textPrimary, fontSize: fontSize.title, fontWeight: '600' },
  subtitle: { color: colors.textSecondary, fontSize: fontSize.xs },
  row: {
    minHeight: 52, paddingHorizontal: space.s4, paddingVertical: space.s2,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s2,
  },
  rowLabel: { flexShrink: 1, color: colors.textPrimary, fontSize: fontSize.base },
  rowValue: { flexShrink: 2, color: colors.textSecondary, fontSize: fontSize.sm, textAlign: 'right' },
  memoryTitle: { paddingHorizontal:space.s4, paddingTop:space.s3 },
  flush: { paddingHorizontal:0 },
  address: { flexDirection:'row', alignItems:'center', backgroundColor:colors.surfaceAlt, borderRadius:radius.lg },
  eye: { width:44, height:44, alignItems:'center', justifyContent:'center', borderRadius:radius.lg },
  memoryPreview: { color: colors.textPrimary, fontSize: fontSize.body, lineHeight: 22 },
  memoryInput: {
    minHeight: 160, maxHeight: 320, padding: space.s4,
    color: colors.textPrimary, fontSize: fontSize.body, lineHeight: 22, textAlignVertical: 'top',
  },
  memoryActions: {
    flexDirection: 'row', justifyContent: 'flex-end', gap: space.s4,
    paddingHorizontal: space.s4, paddingBottom: space.s3,
  },
  settingsHint: { color: colors.textSecondary, fontSize: fontSize.sm, paddingHorizontal: space.s4, paddingBottom: space.s3 },
  error: { color: colors.fail, fontSize: fontSize.caption, paddingTop: space.s3 },
});
