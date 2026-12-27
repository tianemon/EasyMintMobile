import { uiCopy } from '../components/ui-copy';
import { useRef } from 'react';
import { BlurTargetView } from 'expo-blur';
import { ScanSquare } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackground } from '../components/AmbientBackground';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View, type ViewInstance } from 'react-native';
import { Text } from '../components/Typography';
import { Button } from '../components/Button';
import { FloatingHeader, HEADER_HEIGHT } from '../components/Header';
import { Glass } from '../components/Glass';
import { ChevronIcon, iconSize } from '../components/icons';
import { PressableScale } from '../components/PressableScale';
import { displayDeviceName } from '../security/credential-store';
import type { StoredDevice } from '../security/credential-store';
import { formatLastSeen } from '../session/session-time';
import { makeCommonStyles } from '../theme/commonStyles';
import type { ThemeColors } from '../theme/tokens';
import { chatInset, fontSize, miboNeutral, radius, space } from '../theme/tokens';
import { listBottomPadding, listFabGap, listFabSize, tabBarHeight } from '../theme/layout';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import type { ConnectionStatus } from '../types';

type HomeScreenProps = {
  devices: StoredDevice[];
  activePcId: string | null;
  connection: ConnectionStatus;
  refreshing: boolean;
  /** 配对中的六位码（非空时盖住列表，走配对引导） */
  pairCode: string;
  error: string;
  onRefresh: () => void;
  onOpenDevice: (device: StoredDevice) => void;
  onAddDevice: () => void;
  onMiBo?: () => void;
  bottomInset?: number;
  onOpenSettings: () => void;
};

/**
 * 一级首页：已配对的电脑列表。
 *
 * 打开 app 不再整屏等连接——首页立刻渲染，当前设备那一行的圆点自己从「正在连接」走到
 * 「已连接」。点哪台进哪台的会话；其余设备的连接在后台按需建立（见 App 的 openDevice）。
 */
export function HomeScreen(props: HomeScreenProps) {
  const insets = useSafeAreaInsets();
  const blurTarget = useRef<ViewInstance>(null);
  const { devices, activePcId, connection, pairCode, error, bottomInset = tabBarHeight } = props;
  const styles = useThemedStyles(makeStyles);
  const commonStyles = useThemedStyles(makeCommonStyles);
  const { colors, effectiveMode } = useTheme();
  const neutral = miboNeutral[effectiveMode];

  // 配对中的六位码：沿用旧版的居中卡片，配对完成后自动回列表
  if (pairCode) {
    return <View style={commonStyles.center}>
      <Text style={styles.codeHint}>配对电脑 · 请在电脑上核对并确认</Text>
      <Text style={styles.code}>{pairCode}</Text>
      <Text style={commonStyles.help}>确认后可接续电脑项目。个人 MiBo 需另扫 MiBo 码。</Text>
    </View>;
  }

  return <View style={commonStyles.fill}>
    <BlurTargetView ref={blurTarget} style={commonStyles.fill}>
    <AmbientBackground style={{ bottom: -insets.bottom }} />
    {/* 设备通常只有一两台：卡片**贴着内容**长，不留一整块空面板；
        长列表（会话/项目）才铺平——那是另一种版式，见 SessionsScreen */}
    <ScrollView contentContainerStyle={[styles.content, { paddingTop: insets.top + HEADER_HEIGHT + 6, paddingBottom: listBottomPadding(bottomInset, !!devices.length) }]} showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl progressViewOffset={insets.top + HEADER_HEIGHT} refreshing={props.refreshing} onRefresh={props.onRefresh}
        tintColor={colors.textMuted} colors={[colors.textMuted]} />}>
      {devices.length ? <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
        {devices.map((item, index) => {
          const isActive = item.pcId === activePcId;
          const connected = isActive && connection === 'connected';
          const connecting = isActive && connection === 'connecting';
          const ip = item.addresses.find((address) => /^\d+\./.test(address)) ?? item.addresses[0];
          const tail = connected
            ? ip ?? ''
            : item.lastConnectedAt ? `上次 ${formatLastSeen(item.lastConnectedAt)}` : '';
          return <Pressable key={item.pcId} accessibilityRole="button" onPress={() => props.onOpenDevice(item)}
            style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}>
            {index > 0 && <View style={styles.divider} />}
            <View style={styles.rowMain}>
              <Text numberOfLines={1} style={styles.deviceName}>{displayDeviceName(item.pcName)}</Text>
              <View style={styles.statusLine}>
                <View style={[styles.dot, connected ? styles.dotOn : connecting ? styles.dotPending : styles.dotOff]} />
                <Text style={[styles.statusText, { color: connected ? colors.settingsConnected : neutral.textSecondary }]}>{connected ? '已连接' : connecting ? '正在连接' : '未连接'}</Text>
                {!!tail && <Text numberOfLines={1} style={[styles.statusTail, { color: neutral.textSecondary }]}>· {tail}</Text>}
              </View>
            </View>
            <ChevronIcon size={iconSize.nav} color={neutral.textSecondary} />
          </Pressable>;
        })}
      </Glass> : <View style={styles.empty}>
        <Text style={styles.emptyTitle}>接续电脑项目</Text>
        <Text style={styles.emptyText}>手机和电脑连同一局域网，扫描电脑「工具箱 → 连接手机」的二维码，即可接续项目会话。</Text>
        <Button label="扫码配对电脑" onPress={props.onAddDevice} />
        {!!error && <Text style={styles.error}>{uiCopy(error)}</Text>}
      </View>}
      {props.onMiBo && <View style={styles.next}>
        {!!devices.length && <Text style={styles.emptyText}>点选电脑可接续项目会话。个人 MiBo 尚未连接。</Text>}
        <Button compact secondary label="连接我的 MiBo" onPress={props.onMiBo} />
      </View>}
    </ScrollView>
    </BlurTargetView>
    <FloatingHeader title="项目设备" topInset={insets.top} blurTarget={blurTarget} onOpenSettings={props.onOpenSettings} />
    {!!devices.length && <PressableScale accessibilityLabel="添加设备" onPress={props.onAddDevice} style={[styles.fab, { bottom: bottomInset + listFabGap }]}>
      <Glass variant="liquid" composerOptics radius={listFabSize / 2} blur blurTarget={blurTarget} intensity={8} sheen={false} elevated={false} fill={colors.liquidClearFill} style={styles.fabGlass}>
        <View style={styles.fabInner}><ScanSquare size={22} strokeWidth={2} color={colors.floatingActionIcon} /></View>
      </Glass>
    </PressableScale>}
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  // 列表面板：左右各留 12，行内仍用 chatInset，于是正文左沿 = 28（与原型一致）
  content: { paddingHorizontal: chatInset },
  card: { overflow: 'hidden' },
  row: { paddingHorizontal: chatInset, paddingVertical: 14, flexDirection: 'row', alignItems: 'center', gap: space.s3 },
  // 玻璃上的按压反馈用一层薄白光，不要灰底（灰底会把玻璃压脏）
  rowPressed: { backgroundColor: colors.glassPress },
  divider: { position: 'absolute', top: 0, left: chatInset, right: chatInset, height: StyleSheet.hairlineWidth, backgroundColor: colors.divider },
  rowMain: { flex: 1, minWidth: 0 },
  deviceName: { fontSize: 15, fontWeight: '600', lineHeight: 20, color: colors.textPrimary },
  statusLine: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 5 },
  dot: { width: 8, height: 8, borderRadius: radius.full },
  dotOn: { backgroundColor: colors.settingsConnected },
  dotPending: { backgroundColor: colors.warning },
  dotOff: { backgroundColor: colors.dotGray },
  statusText: { fontSize: fontSize.xs },
  // 尾巴（IP / 上次在线）弱一档，且必须能截断：IPv6 很长，不能把行撑开
  statusTail: { flexShrink: 1, fontSize: fontSize.xs },
  empty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: space.s3, paddingBottom: space.s2 },
  next: { alignItems: 'center', marginTop: space.s4 },
  emptyTitle: { fontSize: fontSize.md, fontWeight: '600', color: colors.textPrimary },
  emptyText: { fontSize: fontSize.sm, lineHeight: 20, color: colors.textMuted, textAlign: 'center', marginBottom: space.s2 },
  error: { fontSize: fontSize.sm, color: colors.danger, textAlign: 'center' },
  codeHint: { fontSize: fontSize.base, color: colors.textSecondary },
  code: { fontSize: fontSize.display, fontWeight: '800', letterSpacing: 7, color: colors.accent },
  fab: { position: 'absolute', right: 28, width: listFabSize, height: listFabSize },
  fabGlass: { width: listFabSize, height: listFabSize },
  fabInner: { flex: 1, alignItems: 'center', justifyContent: 'center' },
});
