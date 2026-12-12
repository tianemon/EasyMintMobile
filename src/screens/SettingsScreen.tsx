import { uiCopy } from '../components/ui-copy';
import { PickerBlurTarget } from '../components/PickerSurface';
import appConfig from '../../app.json';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ActivityIndicator, Keyboard, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Typography';
import { ChevronIcon } from '../components/icons';
import { nativeApplicationVersion, nativeBuildVersion } from 'expo-application';
import { openAndroidUpdate, useManualAndroidUpdate } from '../updates/use-android-update';
import { BottomPull, listOverScrollMode } from '../components/BottomPull';
import { SettingsDisclosure } from '../components/SettingsDisclosure';
import { Button } from '../components/Button';
import { AppearanceSlider } from '../components/AppearanceSlider';
import { Glass } from '../components/Glass';
import { FloatingHeader, HEADER_HEIGHT } from '../components/Header';
import { BlurTargetView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackground } from '../components/AmbientBackground';
import { PressableScale } from '../components/PressableScale';
import { displayDeviceName } from '../security/credential-store';
import type { StoredDevice } from '../security/credential-store';
import { clearVoiceKey, loadVoiceKey, saveVoiceKey, voiceKeyProblem } from '../security/voice-key-store';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, radius, space } from '../theme/tokens';
import { MistNeutralScope, useTheme, useThemedStyles } from '../theme/theme-context';
import type { ConnectionStatus } from '../types';

export type SettingsSection = 'general' | 'mibo';

type SettingsScreenProps = {
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  miboContent: ReactNode;
  device: StoredDevice | null;
  connection: ConnectionStatus;
  onBack: () => void;
  onRepair: () => void;
  onForget: () => void;
  /** 本机在电脑上显示的名字（iOS 拿不到系统设备名，只能让用户自己起） */
  selfName: string;
  onRenameSelf: (name: string) => void;
};

const build = nativeBuildVersion ?? (Platform.OS === 'android' ? appConfig.expo.android.versionCode : null);
const VERSION = `${nativeApplicationVersion ?? appConfig.expo.version}${build ? ' (' + build + ')' : ''}`;

/** 行高：设置行统一 52，比列表行略高——设置页要点得准，也撑得起分组之间的呼吸 */
const ROW_HEIGHT = 52;
/** 卡片内文字与分隔线的左内边距 */
const CARD_INSET = space.s4;

function AndroidUpdateRow() {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const { result, check } = useManualAndroidUpdate();
  const update = typeof result === 'object' ? result : null;
  const busy = result === 'checking';
  const message = update ? '发现新版本 ' + update.version
    : result === 'current' ? '已是最新版本'
    : result === 'failed' ? '检查失败，点按重试'
    : result === 'unsupported' ? '暂无适配此设备的安装包'
    : busy ? '检查中…' : '';
  return <Pressable accessibilityRole="button" disabled={busy || result === 'unsupported'}
    accessibilityState={{ busy, disabled: busy || result === 'unsupported' }}
    onPress={() => update ? openAndroidUpdate(update) : void check()}
    style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
    <Text style={[styles.rowLabel, styles.actionAccentText]}>{update ? '下载更新' : '检查更新'}</Text>
    <Text accessibilityLiveRegion="polite" style={styles.rowValue}>{message}</Text>
    {busy ? <ActivityIndicator size="small" color={colors.textSecondary} />
      : result !== 'unsupported' && <ChevronIcon size={15} color={colors.textSecondary} />}
  </Pressable>;
}

/** 通用与 MiBo 各自保留滚动位置和编辑草稿，切换入口始终可见。 */
export function SettingsScreen(props: SettingsScreenProps) {
  return <MistNeutralScope><SettingsScreenBody {...props} /></MistNeutralScope>;
}

function SettingsScreenBody({ section, onSectionChange, miboContent, device, connection, onBack, onRepair, onForget, selfName, onRenameSelf }: SettingsScreenProps) {
  const [visitedMiBo, setVisitedMiBo] = useState(section === 'mibo');
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  /** 语音识别密钥：已配置显示固定掩码，从不回显明文 */
  const [voiceKey, setVoiceKey] = useState('');
  const [editingKey, setEditingKey] = useState(false);
  const [draftKey, setDraftKey] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [keyError, setKeyError] = useState('');
  const { colors, effectiveMode } = useTheme();
  const insets = useSafeAreaInsets();
  const blurTarget = useRef<View>(null);
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  const status = connection === 'connected' ? '已连接' : connection === 'connecting' ? '正在连接' : '未连接';
  const ip = device?.addresses.find((address) => /^\d+\./.test(address)) ?? device?.addresses[0];

  useEffect(() => { void loadVoiceKey().then(setVoiceKey); }, []);
  useEffect(() => { if (section === 'mibo') setVisitedMiBo(true); }, [section]);

  const commitName = (): void => {
    if (!editingName) return;
    setEditingName(false);
    const next = draftName.trim();
    if (next && next !== selfName) onRenameSelf(next);
  };

  const cancelKey = (): void => {
    Keyboard.dismiss();
    setEditingKey(false);
    setDraftKey('');
    setKeyError('');
  };

  const commitKey = async (): Promise<void> => {
    if (!editingKey || savingKey) return;
    const next = draftKey.trim();
    const problem = voiceKeyProblem(next);
    if (problem) { setKeyError(problem); return; }
    setSavingKey(true);
    try {
      await saveVoiceKey(next);
      setVoiceKey(next);
      cancelKey();
    } catch {
      setKeyError('保存失败，原密钥未更改；请重试');
    } finally { setSavingKey(false); }
  };

  const forgetKey = async (): Promise<void> => {
    if (savingKey) return;
    setSavingKey(true);
    try {
      await clearVoiceKey();
      setVoiceKey('');
      cancelKey();
    } catch {
      setKeyError('未能清除密钥，请重试');
    } finally { setSavingKey(false); }
  };

  const tabs = <View style={styles.sections} accessibilityRole="tablist" accessibilityLabel="设置">
    {(['general', 'mibo'] as const).map(key => <Pressable key={key} accessibilityRole="tab"
      accessibilityState={{ selected: section === key }} hitSlop={{ top: 5, bottom: 5 }}
      style={({ pressed }) => [styles.section, section === key && styles.sectionActive, pressed && styles.sectionPressed]}
      onPress={() => { Keyboard.dismiss(); onSectionChange(key); }}>
      <Text numberOfLines={1} style={[styles.sectionLabel, section === key && styles.sectionLabelActive]}>
        {key === 'general' ? '通用' : 'MiBo'}
      </Text>
    </Pressable>)}
  </View>;
  const pane = (key: SettingsSection, body: ReactNode) => <View key={key}
    style={section === key ? commonStyles.fill : styles.hidden} accessibilityElementsHidden={section !== key}
    importantForAccessibility={section === key ? 'auto' : 'no-hide-descendants'}>
    <BottomPull>
      <ScrollView style={commonStyles.fill} overScrollMode={listOverScrollMode}
        contentContainerStyle={{ paddingTop: insets.top + HEADER_HEIGHT }}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {body}
      </ScrollView>
    </BottomPull>
  </View>;
  return <PickerBlurTarget.Provider value={blurTarget}><View style={commonStyles.fill}>
    <BlurTargetView ref={blurTarget} style={commonStyles.fill}>
    {Platform.OS === 'android' && <AmbientBackground style={{ bottom: -insets.bottom }} />}
    {(section === 'mibo' || visitedMiBo) && pane('mibo', miboContent)}
    {pane('general', <View style={styles.content}>
      <Text style={styles.groupLabel}>外观</Text>
      <View style={styles.sliderWrap}><AppearanceSlider /></View>

      <Text style={styles.groupLabel}>设备与连接</Text>
      <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
        {editingName ? (
          <View style={styles.row}>
            <TextInput
              autoFocus
              value={draftName}
              onChangeText={setDraftName}
              onBlur={commitName}
              onSubmitEditing={() => Keyboard.dismiss()}
              maxLength={40}
              returnKeyType="done"
              placeholder="给这台手机起个名字"
              placeholderTextColor={colors.textMuted}
              style={styles.nameInput}
            />
          </View>
        ) : (
          <PressableScale onPress={() => { setDraftName(selfName); setEditingName(true); }} innerStyle={styles.row}>
            <Text style={styles.rowLabel}>本机名称</Text>
            <Text numberOfLines={1} style={[styles.rowValue, styles.selfName]}>{selfName || '未命名'}</Text>
            <ChevronIcon size={15} color={colors.textSecondary} />
          </PressableScale>
        )}
        <View style={[styles.dividerLine, styles.cardDivider]} />
        {device ? <SettingsDisclosure key={device.pcId} label="配对电脑" summary={
          <View style={styles.rowMain}>
            <Text numberOfLines={1} style={styles.deviceName}>{displayDeviceName(device.pcName)}</Text>
            <View style={styles.statusLine}>
              <View style={[styles.dot, connection === 'connected' ? styles.dotOn
                : connection === 'connecting' ? styles.dotPending : styles.dotOff]} />
              <Text style={[styles.statusText, connection === 'connected' && { color: colors.settingsConnected }]}>{status}</Text>
              {!!ip && <Text numberOfLines={1} style={styles.ip}>· {ip}</Text>}
            </View>
          </View>
        }>
          <View style={styles.actions}>
            <Button compact secondary onPress={onRepair} label="重新配对" />
            <Button compact secondary danger onPress={onForget} label="移除此电脑" />
          </View>
        </SettingsDisclosure> : <PressableScale onPress={onRepair} innerStyle={styles.row}>
          <Text style={[styles.rowLabel, styles.actionAccentText]}>配对电脑</Text>
          <ChevronIcon size={15} color={colors.textSecondary} />
        </PressableScale>}
      </Glass>

      <Text style={styles.groupLabel}>语音输入</Text>
      <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
        {editingKey ? (
          <>
          <Text style={styles.voiceExplanation}>DeepSeek API 密钥</Text>
          <View style={styles.row}>
            <TextInput
              autoFocus
              value={draftKey}
              onChangeText={(value) => { setDraftKey(value); setKeyError(''); }}
              onSubmitEditing={() => Keyboard.dismiss()}
              accessibilityLabel="DeepSeek 语音转写 API 密钥"
              editable={!savingKey}
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={256}
              returnKeyType="done"
              placeholder={voiceKey ? "粘贴新的 API 密钥" : "粘贴 DeepSeek API 密钥"}
              placeholderTextColor={colors.textMuted}
              style={[styles.nameInput, effectiveMode === 'dark' && styles.keyField]}
            />
          </View>
          <View style={[styles.dividerLine, styles.cardDivider]} />
          <View style={styles.actions}>
            {!!voiceKey && <Button compact secondary danger label="清除密钥" disabled={savingKey}
              onPress={() => void forgetKey()} />}
            <Button compact secondary label="取消" disabled={savingKey} onPress={cancelKey} />
            <Button compact tone="mist" label={savingKey ? '保存中…' : '保存'}
              disabled={savingKey || !draftKey.trim()} onPress={() => void commitKey()} />
          </View>
          </>
        ) : (
          <PressableScale disabled={savingKey} accessibilityLabel={voiceKey ? 'DeepSeek API 密钥，已配置，点按更换' : 'DeepSeek API 密钥，未配置'}
            onPress={() => { setKeyError(''); setDraftKey(''); setEditingKey(true); }} innerStyle={styles.row}>
            <Text style={styles.rowLabel}>DeepSeek API 密钥</Text>
            <Text style={styles.rowValue}>{voiceKey ? '••••••••' : '未配置'}</Text>
            <ChevronIcon size={15} color={colors.textSecondary} />
          </PressableScale>
        )}
        {!!keyError && <>
          <View style={[styles.dividerLine, styles.cardDivider]} />
          <View style={styles.row}><Text style={styles.error}>{uiCopy(keyError)}</Text></View>
        </>}
      </Glass>

      <Text style={styles.groupLabel}>关于 EasyMint</Text>
      <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>当前版本</Text>
          <Text style={styles.rowValue}>{VERSION}</Text>
        </View>
        {Platform.OS === 'android' && <>
          <View style={[styles.dividerLine, styles.cardDivider]} />
          <AndroidUpdateRow />
        </>}
      </Glass>
    </View>)}
    </BlurTargetView>
    <FloatingHeader title={tabs} onBack={onBack} topInset={insets.top} blurTarget={blurTarget} />
  </View></PickerBlurTarget.Provider>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  hidden: { display: 'none' },
  content: { paddingHorizontal: chatInset, paddingTop: 2, paddingBottom: 32 },
  sections: { flexDirection: 'row', borderRadius: radius.full, backgroundColor: colors.surfaceAlt, padding: 2 },
  section: { flexShrink: 1, minHeight: 34, paddingHorizontal: space.s4, borderRadius: radius.full,
    alignItems: 'center', justifyContent: 'center' },
  sectionActive: { backgroundColor: colors.settingsActionFill },
  sectionPressed: { opacity: 0.7 },
  sectionLabel: { color: colors.textSecondary, fontSize: fontSize.body, fontWeight: '600' },
  sectionLabelActive: { color: colors.settingsActionText },
  groupLabel: { paddingLeft: CARD_INSET, paddingTop: 20, paddingBottom: 8,
    fontSize: fontSize.sm, fontWeight: '600', color: colors.textSecondary },
  // 滑块与卡片同宽（内容区已含 chatInset），此处不再叠内边距
  sliderWrap: { height: 54 },
  card: { overflow: 'hidden' },
  row: {
    minHeight: ROW_HEIGHT, paddingHorizontal: CARD_INSET, paddingVertical: space.s2,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s2,
  },
  rowMain: { flex: 1, minWidth: 0, alignItems: 'flex-end' },
  deviceName: { fontSize: fontSize.body, color: colors.settingsDeviceName },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 3 },
  dot: { width: 8, height: 8, borderRadius: radius.full },
  dotOn: { backgroundColor: colors.success },
  dotPending: { backgroundColor: colors.warning },
  dotOff: { backgroundColor: colors.dotGray },
  statusText: { fontSize: fontSize.xs, color: colors.textSecondary },
  ip: { flexShrink: 1, fontSize: fontSize.xs, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  // 分隔线左右各内缩 CARD_INSET，与内容同宽——只给左边缩、右边顶到卡片边，视觉上是歪的
  dividerLine: { height: StyleSheet.hairlineWidth, backgroundColor: colors.settingsDivider },
  cardDivider: { marginHorizontal: CARD_INSET },
  actions: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end',
    paddingHorizontal: CARD_INSET, paddingVertical: space.s3, gap: space.s2 },
  pressed: { backgroundColor: colors.inputField },
  actionAccentText: { color: colors.settingsDeviceName, fontWeight: '600' },
  voiceExplanation: { paddingHorizontal: CARD_INSET, paddingTop: space.s3,
    color: colors.textPrimary, fontSize: fontSize.base },
  rowLabel: { fontSize: fontSize.base, color: colors.textPrimary },
  // 与设置行同高，点进输入时不跳高度
  nameInput: { flex: 1, fontSize: fontSize.body, color: colors.textPrimary, padding: 0 },
  keyField: { minHeight: 38, paddingHorizontal: space.s2, borderRadius: radius.lg, backgroundColor: colors.settingsKeyBg },
  rowValue: { flex: 1, textAlign: 'right', fontSize: fontSize.sm, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  selfName: { color: colors.settingsDeviceName },
  error: { fontSize: fontSize.sm, color: colors.danger },
});
