import { NeutralSwitch as Switch } from '../components/NeutralSwitch';
import { CredentialInput, CredentialEye } from '../components/CredentialInput';
import { uiCopy } from '../components/ui-copy';
import { PickerBlurTarget } from '../components/PickerSurface';
import appConfig from '../../app.json';
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AccessibilityInfo, ActivityIndicator, Animated, Easing, Keyboard, Platform, Pressable, ScrollView, StyleSheet, View, type ViewInstance, type LayoutRectangle } from 'react-native';
import { Text, TextInput } from '../components/Typography';
import { ChevronIcon } from '../components/icons';
import { nativeApplicationVersion, nativeBuildVersion } from 'expo-application';
import { androidStableUpdatesEnabled, openAndroidUpdate, useManualAndroidUpdate } from '../updates/use-android-update';
import { androidDownloader, useAndroidDownload } from '../updates/android-download';
import { BottomPull, listOverScrollMode } from '../components/BottomPull';
import { SettingsDisclosure } from '../components/SettingsDisclosure';
import { Button } from '../components/Button';
import { hasNativeLens } from '../components/LensBackdrop';
import { useTabPan } from '../components/TabPan';
import { AppearanceSlider } from '../components/AppearanceSlider';
import { SettingsGlass, SettingsText, SettingsThemePaint } from '../theme/SettingsThemePaint';
import { FloatingHeader, HEADER_HEIGHT } from '../components/Header';
import { BlurTargetView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { SettingsAmbientBackground } from '../components/AmbientBackground';
import { PressableScale } from '../components/PressableScale';
import { displayDeviceName } from '../security/credential-store';
import type { StoredDevice } from '../security/credential-store';
import { clearVoiceKey, loadVoiceKey, saveVoiceKey, voiceKeyProblem } from '../security/voice-key-store';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, radius, space } from '../theme/tokens';
import { MistNeutralScope, useTheme, useThemedStyles } from '../theme/theme-context';
import type { ConnectionStatus } from '../types';

const sections = { general: '通用', mibo: 'MiBo', connections: '连接' } as const;
export type SettingsSection = keyof typeof sections;
const sectionOrder = Object.keys(sections) as SettingsSection[];
const sectionPositions = sectionOrder.map((_, index) => index);
const INDICATOR_BASE_WIDTH = 48;

type SettingsScreenProps = {
  section: SettingsSection;
  onSectionChange: (section: SettingsSection) => void;
  miboContent: ReactNode;
  connectionsContent: ReactNode;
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
  const view = useAndroidDownload();
  const update = typeof result === 'object' ? result : null;
  const download = view.download;
  const busy = result === 'checking' || view.busy;
  const message = download ? (
    download.phase === 'ready' ? `已下载 ${download.version}`
      : download.phase === 'failed' ? '下载失败，点按重试'
      : download.phase === 'waiting' ? '等待网络'
      : `${Math.min(100, Math.floor(download.bytes / download.size * 100))}%`
  ) : update ? '发现新版本 ' + update.version
    : result === 'current' ? '已是最新版本'
    : result === 'failed' ? '检查失败，点按重试'
    : result === 'unsupported' ? '暂无适配此设备的安装包'
    : busy ? '检查中…' : '';
  const title = download ? (download.phase === 'ready' ? '安装更新' : '查看下载') : update ? '下载更新' : '检查更新';
  return <>
    <Pressable accessibilityRole="button" disabled={busy || result === 'unsupported'}
      accessibilityState={{ busy, disabled: busy || result === 'unsupported' }}
      onPress={() => download ? androidDownloader.show() : update ? openAndroidUpdate(update) : void check()}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <SettingsText tone="settingsDeviceName" style={[styles.rowLabel, styles.actionAccentText]}>{title}</SettingsText>
      <SettingsText tone="textSecondary" accessibilityLiveRegion="polite" style={styles.rowValue}>{message}</SettingsText>
      {busy ? <ActivityIndicator size="small" color={colors.textSecondary} />
        : result !== 'unsupported' && <ChevronIcon size={15} color={colors.textSecondary} />}
    </Pressable>
    {androidDownloader.supported && <>
      <View style={[styles.dividerLine, styles.cardDivider]} />
      <View style={styles.row}>
        <SettingsText tone="textPrimary" style={[styles.rowLabel, styles.autoUpdateLabel]}>仅在 Wi-Fi 下自动下载更新</SettingsText>
        <Switch accessibilityLabel="仅在 Wi-Fi 下自动下载更新" value={view.autoDownload}
          disabled={!view.loaded || view.busy || result === 'unsupported'}
          onValueChange={enabled => void (async () => {
            await androidDownloader.setAutoDownload(enabled);
            if (enabled && androidDownloader.getSnapshot().autoDownload && !androidDownloader.getSnapshot().download) {
              if (update) await androidDownloader.start(update, true);
              else await check(true);
            }
          })()}/>
      </View>
    </>}
  </>;
}

/** 通用与 MiBo 各自保留滚动位置和编辑草稿，切换入口始终可见。 */
export function SettingsScreen(props: SettingsScreenProps) {
  return <MistNeutralScope><SettingsScreenBody {...props} /></MistNeutralScope>;
}

function SettingsScreenBody({ section, onSectionChange, miboContent, connectionsContent, device, connection, onBack, onRepair, onForget, selfName, onRenameSelf }: SettingsScreenProps) {
  const [visitedMiBo, setVisitedMiBo] = useState(section === 'mibo');
  const [keepConnections, setKeepConnections] = useState(section === 'connections');
  const [pageWidth, setPageWidth] = useState(0);
  const [tabLayouts, setTabLayouts] = useState<Partial<Record<SettingsSection, LayoutRectangle>>>({});
  const [reduceMotion, setReduceMotion] = useState(true);
  const sectionIndex = sectionOrder.indexOf(section);
  const previousIndex = useRef(sectionIndex);
  const position = useRef(new Animated.Value(sectionIndex)).current;
  const [freezeBackdrop, setFreezeBackdrop] = useState(false);
  const backdropSequence = useRef(0);
  const backdropTicket = useRef(0);
  const freezeHeader = () => {
    if (!hasNativeLens) return 0;
    setFreezeBackdrop(true);
    return backdropTicket.current = ++backdropSequence.current;
  };
  const resumeHeader = (ticket = backdropTicket.current) => {
    if (ticket && ticket === backdropTicket.current) {
      backdropTicket.current = 0;
      setFreezeBackdrop(false);
    }
  };
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  /** 语音识别密钥：已配置显示固定掩码，从不回显明文 */
  const [hasVoiceKey, setHasVoiceKey] = useState(false);
  const [editingKey, setEditingKey] = useState(false);
  const [draftKey, setDraftKey] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [keyError, setKeyError] = useState('');
  const { colors, effectiveMode } = useTheme();
  const insets = useSafeAreaInsets();
  const blurTarget = useRef<ViewInstance>(null);
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  const status = connection === 'connected' ? '已连接' : connection === 'connecting' ? '正在连接' : '未连接';
  const ip = device?.addresses.find((address) => /^\d+\./.test(address)) ?? device?.addresses[0];

  useEffect(() => { void loadVoiceKey().then(value => setHasVoiceKey(!!value)); }, []);
  useEffect(() => {
    let active = true;
    let receivedChange = false;
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      receivedChange = true;
      setReduceMotion(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (active && !receivedChange) setReduceMotion(value);
    }).catch(() => {});
    return () => { active = false; subscription.remove(); };
  }, []);

  const settle = (index: number, moving = true) => {
    if (!pageWidth || reduceMotion) {
      position.setValue(index);
      resumeHeader();
      if (index !== 2) setKeepConnections(false);
      return;
    }
    // The indicator and page read the same position through both drags and native animations.
    const ticket = moving ? freezeHeader() : 0;
    const slide = Animated.timing(position, {
      toValue: index, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true, isInteraction: false,
    });
    slide.start(({ finished }) => {
      if (!finished || (ticket && ticket !== backdropTicket.current)) return;
      if (ticket) resumeHeader(ticket);
      if (index !== 2) setKeepConnections(false);
    });
    return () => slide.stop();
  };

  const tabCenters = sectionOrder.flatMap(key => {
    const layout = tabLayouts[key];
    return layout?.width ? [layout.x + layout.width / 2] : [];
  });
  const pickSection = (index: number) => {
    if (sectionIndex === index) return;
    if (pageWidth && !reduceMotion) freezeHeader();
    Keyboard.dismiss();
    onSectionChange(sectionOrder[index]);
  };
  const { drag, panHandlers } = useTabPan(position, {
    centers: pageWidth && tabCenters.length === sectionOrder.length ? tabCenters : [],
    selected: sectionIndex,
    onSelect: pickSection,
    onSettle: settle,
    onStart: () => { freezeHeader(); setVisitedMiBo(true); setKeepConnections(true); },
  });

  useLayoutEffect(() => {
    const previous = previousIndex.current;
    previousIndex.current = sectionIndex;
    if (section === 'mibo' || (!reduceMotion && Math.abs(previous - sectionIndex) > 1)) setVisitedMiBo(true);
    if (section === 'connections') setKeepConnections(true);
    if (drag.current) return;
    return settle(sectionIndex, previous !== sectionIndex || !!backdropTicket.current);
  }, [pageWidth, position, reduceMotion, section, sectionIndex]);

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
      setHasVoiceKey(true);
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
      setHasVoiceKey(false);
      cancelKey();
    } catch {
      setKeyError('未能清除密钥，请重试');
    } finally { setSavingKey(false); }
  };

  // Keep every pane one viewport wide. The old 3× strip was a large moving
  // layer under the Android header blur; fully offscreen panes can now skip
  // drawing without unmounting, laying out again, or losing scroll position.
  const paneMotion = useMemo(() => sectionPositions.map(index => ({
    transform: [{ translateX: position.interpolate({
      inputRange: sectionPositions,
      outputRange: sectionPositions.map(current => (index - current) * pageWidth),
      extrapolate: 'clamp',
    }) }],
    opacity: position.interpolate({
      inputRange: [index - 1, index - 0.999, index + 0.999, index + 1],
      outputRange: [0, 1, 1, 0], extrapolate: 'clamp',
    }),
  })), [pageWidth, position]);
  const indicatorTransform = useMemo(() => {
    const layouts = sectionOrder.map(key => tabLayouts[key]);
    if (!layouts.every((layout): layout is LayoutRectangle => !!layout && layout.width > 0)) return null;
    return [{
      translateX: position.interpolate({
        inputRange: sectionPositions,
        outputRange: layouts.map(({ x, width }) => x + (width - INDICATOR_BASE_WIDTH) / 2),
        extrapolate: 'clamp',
      }),
    }, {
      scaleX: position.interpolate({
        inputRange: sectionPositions,
        outputRange: layouts.map(({ width }) => width / INDICATOR_BASE_WIDTH),
        extrapolate: 'clamp',
      }),
    }];
  }, [position, tabLayouts]);
  const tabs = <View style={styles.sections} accessibilityRole="tablist" accessibilityLabel="设置" {...panHandlers}>
    {indicatorTransform && <Animated.View pointerEvents="none"
      style={[styles.sectionIndicator, { transform: indicatorTransform }]} />}
    {sectionOrder.map(key => <Pressable key={key} accessibilityRole="tab"
      onLayout={({ nativeEvent: { layout } }) => setTabLayouts(previous => {
        const old = previous[key];
        return old?.x === layout.x && old.width === layout.width ? previous : { ...previous, [key]: layout };
      })}
      accessibilityState={{ selected: section === key }} hitSlop={{ top: 5, bottom: 5 }}
      style={({ pressed }) => [styles.section, !indicatorTransform && section === key && styles.sectionActive, pressed && styles.sectionPressed]}
      onPress={() => { if (!drag.current) pickSection(sectionOrder.indexOf(key)); }}>
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} style={[styles.sectionLabel, section === key && styles.sectionLabelActive]}>
        {sections[key]}
      </Text>
    </Pressable>)}
  </View>;
  const pane = (key: SettingsSection, body: ReactNode) => <Animated.View key={key} testID={`settings-pane-${key}`}
    style={pageWidth ? [styles.pane, paneMotion[sectionOrder.indexOf(key)]]
      : section === key ? commonStyles.fill : styles.hidden}
    pointerEvents={section === key ? 'auto' : 'none'} accessibilityElementsHidden={section !== key}
    importantForAccessibility={section === key ? 'auto' : 'no-hide-descendants'}>
    <BottomPull>
      <ScrollView style={commonStyles.fill} overScrollMode={listOverScrollMode}
        contentContainerStyle={{ paddingTop: insets.top + HEADER_HEIGHT }}
        keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {body}
      </ScrollView>
    </BottomPull>
  </Animated.View>;
  return <SettingsThemePaint visible={section === 'general'}><PickerBlurTarget.Provider value={blurTarget}><View style={commonStyles.fill}>
    <BlurTargetView ref={blurTarget} style={commonStyles.fill}>
    <SettingsAmbientBackground idle={Platform.OS === 'android'} style={{ bottom: -insets.bottom }} />
    <View testID="settings-section-viewport" style={styles.viewport} onLayout={({ nativeEvent }) => setPageWidth(nativeEvent.layout.width)}>
    {(section === 'mibo' || visitedMiBo) && pane('mibo', miboContent)}
    {/* 退出动画结束即卸载连接表单，不让密钥草稿留在后台。 */}
    {(section === 'connections' || keepConnections) && pane('connections', connectionsContent)}
    {pane('general', <View style={styles.content}>
      <SettingsText tone="textSecondary" style={styles.groupLabel}>外观</SettingsText>
      <View style={styles.sliderWrap}><AppearanceSlider /></View>

      <SettingsText tone="textSecondary" style={styles.groupLabel}>设备与连接</SettingsText>
      <SettingsGlass variant="frosted" radius={16} elevated={false} style={styles.card}>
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
            <SettingsText tone="textPrimary" style={styles.rowLabel}>本机名称</SettingsText>
            <SettingsText tone="settingsDeviceName" numberOfLines={1} style={[styles.rowValue, styles.selfName]}>{selfName || '未命名'}</SettingsText>
            <ChevronIcon size={15} color={colors.textSecondary} />
          </PressableScale>
        )}
        <View style={[styles.dividerLine, styles.cardDivider]} />
        {device ? <SettingsDisclosure key={device.pcId} label="配对电脑" summary={
          <View style={styles.rowMain}>
            <SettingsText tone="settingsDeviceName" numberOfLines={1} style={styles.deviceName}>{displayDeviceName(device.pcName)}</SettingsText>
            <View style={styles.statusLine}>
              <View style={[styles.dot, connection === 'connected' ? styles.dotOn
                : connection === 'connecting' ? styles.dotPending : styles.dotOff]} />
              <SettingsText tone={connection === 'connected' ? 'settingsConnected' : 'textSecondary'} style={[styles.statusText, connection === 'connected' && { color: colors.settingsConnected }]}>{status}</SettingsText>
              {!!ip && <SettingsText tone="textSecondary" numberOfLines={1} style={styles.ip}>· {ip}</SettingsText>}
            </View>
          </View>
        }>
          <View style={styles.actions}>
            <Button compact secondary onPress={onRepair} label="重新配对" />
            <Button compact secondary danger onPress={onForget} label="移除此电脑" />
          </View>
        </SettingsDisclosure> : <PressableScale onPress={onRepair} innerStyle={styles.row}>
          <SettingsText tone="settingsDeviceName" style={[styles.rowLabel, styles.actionAccentText]}>配对电脑</SettingsText>
          <ChevronIcon size={15} color={colors.textSecondary} />
        </PressableScale>}
      </SettingsGlass>

      <SettingsText tone="textSecondary" style={styles.groupLabel}>语音输入</SettingsText>
      <SettingsGlass variant="frosted" radius={16} elevated={false} style={styles.card}>
        {editingKey ? (
          <>
          <SettingsText tone="textPrimary" style={styles.voiceExplanation}>DeepSeek API 密钥</SettingsText>
          <View style={styles.row}>
            <CredentialInput inline configured={hasVoiceKey} readLocal={loadVoiceKey}
              autoFocus
              value={draftKey}
              onChangeText={(value) => { setDraftKey(value); setKeyError(''); }}
              onSubmitEditing={() => Keyboard.dismiss()}
              accessibilityLabel="DeepSeek 语音转写 API 密钥"
              editable={!savingKey}
              autoCapitalize="none"
              autoCorrect={false}
              maxLength={256}
              returnKeyType="done"
              placeholder="粘贴 DeepSeek API 密钥"
              placeholderTextColor={colors.textMuted}
              style={[styles.nameInput, effectiveMode === 'dark' && styles.keyField]}
            />
          </View>
          <View style={[styles.dividerLine, styles.cardDivider]} />
          <View style={styles.actions}>
            {hasVoiceKey && <Button compact secondary danger label="清除密钥" disabled={savingKey}
              onPress={() => void forgetKey()} />}
            <Button compact secondary label="取消" disabled={savingKey} onPress={cancelKey} />
            <Button compact tone="mist" label={savingKey ? '保存中…' : '保存'}
              disabled={savingKey || !draftKey.trim()} onPress={() => void commitKey()} />
          </View>
          </>
        ) : (
          <View style={styles.voiceRow}>
            <PressableScale style={{ flex: 1 }} disabled={savingKey} accessibilityLabel={hasVoiceKey ? 'DeepSeek API 密钥，已配置，点按更换' : 'DeepSeek API 密钥，未配置'}
              onPress={() => { setKeyError(''); setDraftKey(''); setEditingKey(true); }} innerStyle={styles.row}>
              <SettingsText tone="textPrimary" style={styles.rowLabel}>DeepSeek API 密钥</SettingsText>
              <SettingsText tone="textSecondary" style={styles.rowValue}>{hasVoiceKey ? '••••••••' : '未配置'}</SettingsText>
              <ChevronIcon size={15} color={colors.textSecondary} />
            </PressableScale>
            {hasVoiceKey && <CredentialEye label="DeepSeek API 密钥" readLocal={loadVoiceKey} />}
          </View>
        )}
        {!!keyError && <>
          <View style={[styles.dividerLine, styles.cardDivider]} />
          <View style={styles.row}><SettingsText tone="danger" style={styles.error}>{uiCopy(keyError)}</SettingsText></View>
        </>}
      </SettingsGlass>

      <SettingsText tone="textSecondary" style={styles.groupLabel}>关于 EasyMint</SettingsText>
      <SettingsGlass variant="frosted" radius={16} elevated={false} style={styles.card}>
        <View style={styles.row}>
          <SettingsText tone="textPrimary" style={styles.rowLabel}>当前版本</SettingsText>
          <SettingsText tone="textSecondary" style={styles.rowValue}>{VERSION}</SettingsText>
        </View>
        {Platform.OS === 'android' && <>
          <View style={[styles.dividerLine, styles.cardDivider]} />
          {androidStableUpdatesEnabled ? <AndroidUpdateRow /> : <View style={styles.row}>
            <SettingsText tone="textPrimary" style={styles.rowLabel}>更新渠道</SettingsText>
            <SettingsText tone="textSecondary" style={styles.rowValue}>内测包 · 不检查正式更新</SettingsText>
          </View>}
        </>}
      </SettingsGlass>
    </View>)}
    </View>
    </BlurTargetView>
    <FloatingHeader title={tabs} onBack={onBack} topInset={insets.top} blurTarget={blurTarget} freezeBackdrop={freezeBackdrop} />
  </View></PickerBlurTarget.Provider></SettingsThemePaint>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  hidden: { display: 'none' },
  viewport: { flex: 1, overflow: 'hidden' },
  pane: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0 },
  content: { paddingHorizontal: chatInset, paddingTop: 2, paddingBottom: 32 },
  sections: { flexDirection: 'row', maxWidth: '100%', borderRadius: radius.full, backgroundColor: colors.surfaceAlt, padding: 2 },
  section: { flexShrink: 1, minHeight: 34, paddingHorizontal: space.s2, borderRadius: radius.full,
    alignItems: 'center', justifyContent: 'center' },
  sectionActive: { backgroundColor: colors.settingsActionFill },
  sectionIndicator: { position: 'absolute', top: 2, bottom: 2, left: 0, width: INDICATOR_BASE_WIDTH,
    borderRadius: radius.full, backgroundColor: colors.settingsActionFill },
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
  dotOn: { backgroundColor: colors.settingsConnected },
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
  autoUpdateLabel: { flex: 1, minWidth: 0 },
  rowLabel: { fontSize: fontSize.base, color: colors.textPrimary },
  // 与设置行同高，点进输入时不跳高度
  voiceRow: { flexDirection: 'row', alignItems: 'center' },
  nameInput: { flex: 1, fontSize: fontSize.body, color: colors.textPrimary, padding: 0 },
  keyField: { minHeight: 38, paddingHorizontal: space.s2, borderRadius: radius.lg, backgroundColor: colors.settingsKeyBg },
  rowValue: { flex: 1, textAlign: 'right', fontSize: fontSize.sm, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  selfName: { color: colors.settingsDeviceName },
  error: { fontSize: fontSize.sm, color: colors.danger },
});
