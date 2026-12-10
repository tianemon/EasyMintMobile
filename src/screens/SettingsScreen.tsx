import { uiCopy } from '../components/ui-copy';
import { PickerBlurTarget } from '../components/PickerSurface';
import appConfig from '../../app.json';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Keyboard, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Typography';
import { ChevronIcon } from '../components/icons';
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

const VERSION = `${appConfig.expo.version} (${appConfig.expo.android?.versionCode ?? 1})`;

/** 行高：设置行统一 52，比列表行略高——设置页要点得准，也撑得起分组之间的呼吸 */
const ROW_HEIGHT = 52;
/** 卡片内文字与分隔线的左内边距 */
const CARD_INSET = space.s4;

/**
 * 设置页（二级）。
 *
 * 版式是「页面背景 + 分组卡片」，**不是一整块大玻璃**：之前在整页上盖了一块玻璃面板、
 * 内容全挤在顶部，下半屏是一大块空玻璃——既没有层级，又让玻璃看起来像一块脏板。
 * 现在只有分组本身是卡片（frosted），组与组之间的留白露出环境层，页面才有纵深。
 *
 * 组内用「行 + 内缩分隔线」：设备信息一行，操作按钮一行（并排），关于一行。
 * 操作按钮直接压在卡片上（不再各自包一块玻璃）——在卡片里再嵌玻璃会变成第三层材质，
 * 深色下尤其发灰。
 */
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
      setKeyError('');
    } catch {
      setKeyError('未能清除密钥，请重试');
    } finally { setSavingKey(false); }
  };

  return <PickerBlurTarget.Provider value={blurTarget}><View style={commonStyles.fill}>
    <BlurTargetView ref={blurTarget} style={commonStyles.fill}>
    {Platform.OS === 'android' && <AmbientBackground style={{ bottom: -insets.bottom }} />}
    <ScrollView style={commonStyles.fill} contentContainerStyle={{ paddingTop: insets.top + HEADER_HEIGHT }}
      keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
    <View style={styles.sections} accessibilityRole="tablist">
      {(['general', 'mibo'] as const).map(key => <Pressable key={key} accessibilityRole="tab"
        accessibilityState={{ selected: section === key }} style={({ pressed }) => [styles.section, pressed && styles.sectionPressed]}
        onPress={() => { Keyboard.dismiss(); onSectionChange(key); }}>
        <Text style={[styles.sectionLabel, section === key && styles.sectionLabelActive]}>{key === 'general' ? '通用' : 'MiBo'}</Text>
        <View style={[styles.indicator, section === key && styles.indicatorActive]} />
      </Pressable>)}
    </View>
    <View pointerEvents="none" style={[styles.dividerLine, styles.sectionDivider]} />
    {(section === 'mibo' || visitedMiBo) && <View
      style={section === 'mibo' ? undefined : styles.hidden}
      accessibilityElementsHidden={section !== 'mibo'} importantForAccessibility={section === 'mibo' ? 'auto' : 'no-hide-descendants'}>
      {miboContent}
    </View>}
    {section === 'general' && <View style={styles.content}>
      <Text style={styles.groupLabel}>外观</Text>
      <View style={styles.sliderWrap}><AppearanceSlider /></View>

      <Text style={styles.groupLabel}>本机</Text>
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
            <Text style={styles.rowLabel}>设备名称</Text>
            <Text numberOfLines={1} style={[styles.rowValue, styles.selfName]}>{selfName || '未命名'}</Text>
            <ChevronIcon size={14} color={colors.textSecondary} />
          </PressableScale>
        )}
      </Glass>

      <Text style={styles.groupLabel}>电脑</Text>
      <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
        {device ? <>
          <View style={styles.row}>
            <View style={styles.rowMain}>
              <Text numberOfLines={1} style={styles.deviceName}>{displayDeviceName(device.pcName)}</Text>
              <View style={styles.statusLine}>
                <View style={[styles.dot, connection === 'connected' ? styles.dotOn
                  : connection === 'connecting' ? styles.dotPending : styles.dotOff]} />
                <Text style={[styles.statusText, connection === 'connected' && { color: colors.settingsConnected }]}>{status}</Text>
                {!!ip && <Text numberOfLines={1} style={styles.ip}>· {ip}</Text>}
              </View>
            </View>
          </View>
          <View style={[styles.dividerLine, styles.cardDivider]} />
          <View style={styles.actions}>
            <PressableScale onPress={onRepair} style={styles.actionWrap} innerStyle={styles.action}>
              <Text style={styles.actionText}>重新配对</Text>
            </PressableScale>

            <PressableScale onPress={onForget} style={styles.actionWrap} innerStyle={styles.action}>
              <Text style={[styles.actionText, styles.actionDangerText]}>移除此电脑</Text>
            </PressableScale>
          </View>
        </> : <View style={styles.row}><Text style={styles.empty}>还没有配对的电脑</Text></View>}
      </Glass>

      <Text style={styles.groupLabel}>语音输入</Text>
      <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
        <View style={styles.voiceExplanation}>
          <Text style={styles.rowLabel}>DeepSeek 语音转写服务</Text>
        </View>
        <View style={[styles.dividerLine, styles.cardDivider]} />
        {editingKey ? (
          <>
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
            <PressableScale disabled={savingKey} onPress={cancelKey} style={styles.actionWrap} innerStyle={styles.action}>
              <Text style={styles.actionText}>取消</Text>
            </PressableScale>

            <PressableScale disabled={savingKey || !draftKey.trim()} onPress={() => { void commitKey(); }} style={styles.actionWrap} innerStyle={styles.action}>
              <Text style={[styles.actionText, draftKey.trim() ? styles.actionAccentText : styles.empty]}>{savingKey ? '保存中…' : '保存'}</Text>
            </PressableScale>
          </View>
          </>
        ) : (
          <PressableScale disabled={savingKey} accessibilityLabel={voiceKey ? 'API 密钥，已配置，点按更换' : 'API 密钥，未配置'}
            onPress={() => { setKeyError(''); setDraftKey(''); setEditingKey(true); }} innerStyle={styles.row}>
            <Text style={styles.rowLabel}>API 密钥</Text>
            <Text style={styles.rowValue}>{voiceKey ? '••••••••' : '未配置'}</Text>
            <ChevronIcon size={14} color={colors.textSecondary} />
          </PressableScale>
        )}
        {!!keyError && <>
          <View style={[styles.dividerLine, styles.cardDivider]} />
          <View style={styles.row}><Text style={styles.error}>{uiCopy(keyError)}</Text></View>
        </>}
        {!!voiceKey && !editingKey && <>
          <View style={[styles.dividerLine, styles.cardDivider]} />
          <View style={styles.actions}>
            <PressableScale disabled={savingKey} onPress={() => { void forgetKey(); }} style={styles.actionWrap} innerStyle={styles.action}>
              <Text style={[styles.actionText, styles.actionDangerText]}>清除密钥</Text>
            </PressableScale>
          </View>
        </>}
      </Glass>

      <Text style={styles.groupLabel}>关于</Text>
      <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
        <View style={styles.row}>
          <Text style={styles.rowLabel}>版本</Text>
          <Text style={styles.rowValue}>{VERSION}</Text>
        </View>
      </Glass>
    </View>}
    </ScrollView>
    </BlurTargetView>
    <FloatingHeader title="设置" onBack={onBack} topInset={insets.top} blurTarget={blurTarget} />
  </View></PickerBlurTarget.Provider>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  hidden: { display: 'none' },
  content: { paddingHorizontal: chatInset, paddingTop: 2, paddingBottom: 32 },
  sections: { flexDirection: 'row', marginHorizontal: chatInset },
  sectionDivider: { marginHorizontal: chatInset },
  section: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', gap: 4 },
  sectionPressed: { opacity: 0.55 },
  sectionLabel: { color: colors.textSecondary, fontSize: fontSize.body },
  sectionLabelActive: { color: colors.accent, fontWeight: '600' },
  indicator: { width: 14, height: 3, borderRadius: 2, backgroundColor: 'transparent' },
  indicatorActive: { backgroundColor: colors.accent },
  // 分组标题比内容多缩 4px：视觉上与卡片内的文字更容易连成一组
  groupLabel: {
    paddingLeft: 4, paddingTop: 18, paddingBottom: 8,
    fontSize: fontSize.caption, letterSpacing: 0.4, color: colors.textSecondary,
  },
  // 滑块与卡片同宽（内容区已含 chatInset），此处不再叠内边距
  sliderWrap: { height: 54 },
  card: { overflow: 'hidden' },
  row: {
    minHeight: ROW_HEIGHT, paddingHorizontal: CARD_INSET, paddingVertical: space.s2,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.s3,
  },
  rowMain: { flex: 1, minWidth: 0 },
  deviceName: { fontSize: fontSize.base, fontWeight: '600', color: colors.settingsDeviceName },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 5 },
  dot: { width: 8, height: 8, borderRadius: radius.full },
  dotOn: { backgroundColor: colors.success },
  dotPending: { backgroundColor: colors.warning },
  dotOff: { backgroundColor: colors.dotGray },
  statusText: { fontSize: fontSize.xs, color: colors.textSecondary },
  ip: { flexShrink: 1, fontSize: fontSize.xs, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  // 分隔线左右各内缩 CARD_INSET，与内容同宽——只给左边缩、右边顶到卡片边，视觉上是歪的
  dividerLine: { height: StyleSheet.hairlineWidth, backgroundColor: colors.settingsDivider },
  cardDivider: { marginHorizontal: CARD_INSET },
  actions: { flexDirection: 'row', alignItems: 'center', padding: CARD_INSET, gap: space.s2 },
  actionWrap: { flex: 1, minHeight: 42 },
  action: { alignItems: 'center', justifyContent: 'center', backgroundColor: colors.inputField,
    borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg },
  actionText: { fontSize: fontSize.body, fontWeight: '600', color: colors.textPrimary },
  actionAccentText: { color: colors.accent },
  actionDangerText: { color: colors.danger },
  voiceExplanation: { paddingHorizontal: CARD_INSET, paddingVertical: space.s3 },
  rowLabel: { fontSize: fontSize.body, color: colors.textPrimary },
  // 与设置行同高，点进输入时不跳高度
  nameInput: { flex: 1, fontSize: fontSize.body, color: colors.textPrimary, padding: 0 },
  keyField: { minHeight: 38, paddingHorizontal: space.s2, borderRadius: radius.lg, backgroundColor: colors.settingsKeyBg },
  rowValue: { flex: 1, textAlign: 'right', fontSize: fontSize.sm, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  selfName: { color: colors.settingsDeviceName },
  error: { fontSize: fontSize.sm, color: colors.danger },
  empty: { fontSize: fontSize.sm, color: colors.textSecondary },
});
