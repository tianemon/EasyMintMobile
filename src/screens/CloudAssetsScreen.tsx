import { NeutralSwitch as Switch } from '../components/NeutralSwitch';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { CalendarClock, BookHeart, Wallet, NotebookPen, FolderOpen, SlidersHorizontal } from 'lucide-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { FloatingHeader, HeaderAction, HEADER_ACTION_ICON_SIZE, HEADER_HEIGHT } from '../components/Header';
import { Text } from '../components/Typography';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { fontSize, space, radius, type ThemeColors } from '../theme/tokens';
import { miBoFeatures, featureDefaults, type FeatureId } from '../mibo/mibo-features';
import type { useMiBo } from '../mibo/useMiBo';
import {usePackageSlot, usePackages, PackageIconView} from './MiBoPackageHost';
import { MiBoPlugins } from './MiBoPlugins';
import { mayEditHostSettings } from '../mibo/settings-edit';
import { MiBoPaperModal } from './MiBoPaper';

const icons = { FolderOpen, BookHeart, Wallet, NotebookPen };
const idle = () => () => {};
type Props = { computer?: import('../connection/remote-client').RemoteClient; bottomInset: number; mibo: ReturnType<typeof useMiBo>; onChat: (draft?: string) => void };

export function FeatureHubScreen({ computer, bottomInset, mibo, onChat }: Props) {
  const { top } = useSafeAreaInsets();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const [selected, select] = useState<FeatureId | 'schedule'>();
  const [manage, setManage] = useState(false);
  const cached = useSyncExternalStore(mibo.papers?.subscribe ?? idle, () => mibo.papers?.view().extensions);
  const state = mibo.view?.extensions ?? cached ?? featureDefaults;
  const plugins=usePackageSlot('mibo.features');
  const rows = miBoFeatures.filter(item => state[item.id]);
  const current = rows.find(item => item.id === selected);
  const canManage = mayEditHostSettings(mibo.hostStatus, mibo.active?.instanceId);
  useEffect(() => { if (!canManage) setManage(false); }, [canManage]);
  useEffect(() => { if (!current && selected !== 'schedule') select(undefined); }, [current, selected]);
  function open(id: FeatureId | 'schedule') {
    if (id !== 'schedule' && (!mibo.active || mibo.phase === 'revoked')) return onChat();
    select(id);
  }
  return <View style={styles.page}>
    <ScrollView contentContainerStyle={[styles.grid, { paddingTop: top + HEADER_HEIGHT + space.s3, paddingBottom: bottomInset + space.s4 }]}>
      {rows.map(item => {
        const Icon = icons[item.icon];
        return <View key={item.id} style={styles.cell}>
          <Pressable accessibilityRole="button" accessibilityLabel={item.title} onPress={() => open(item.id)}
            style={({ pressed }) => [styles.tile, pressed && styles.pressed]}>
            <Icon size={34} color={colors.chatHeaderIcon} strokeWidth={1.7} />
            <Text style={styles.title}>{item.title}</Text>
          </Pressable>
        </View>;
      })}
      {(mibo.active || computer) && <View style={styles.cell}>
        <Pressable accessibilityRole="button" accessibilityLabel="定时任务" onPress={() => open('schedule')}
          style={({pressed}) => [styles.tile, pressed && styles.pressed]}>
          <CalendarClock size={34} color={colors.chatHeaderIcon} strokeWidth={1.7}/>
          <Text style={styles.title}>定时任务</Text>
        </Pressable>
      </View>}
      {plugins.map(item=><View key={item.key} style={styles.cell}>
        <Pressable accessibilityRole="button" accessibilityLabel={item.title} onPress={item.run}
          style={({ pressed }) => [styles.tile, pressed && styles.pressed]}>
          <PackageIconView name={item.icon} size={34}/>
          <Text style={styles.title} numberOfLines={2}>{item.title}</Text>
        </Pressable>
      </View>)}
    </ScrollView>
    <FloatingHeader solidRight topInset={top} title="功能" right={canManage ? <HeaderAction label="插件管理" onPress={() => setManage(true)}>
      <SlidersHorizontal size={HEADER_ACTION_ICON_SIZE} color={colors.textPrimary} />
    </HeaderAction> : undefined} />
    {(selected === 'schedule' || current?.surface === 'paper') && <MiBoPaperModal mibo={mibo} computer={computer}
      section={selected === 'schedule' ? 'schedule' : current!.id}
      close={() => select(undefined)} onChat={draft => { select(undefined); onChat(draft); }} />}
    {manage && mibo.active && canManage && <MiBoPlugins key={mibo.active.instanceId} id={mibo.active.instanceId}
      rpc={mibo.rpcForHost} revision={mibo.connectionRevision} onClose={() => setManage(false)}
      features={(query, empty) => <BuiltinFeatures mibo={mibo} query={query} empty={empty} />} />}
  </View>;
}

export function BuiltinFeatures({ mibo, query, empty }: Pick<Props, 'mibo'> & { query: string; empty: boolean }) {
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cached = useSyncExternalStore(mibo.papers?.subscribe ?? idle, () => mibo.papers?.view().extensions);
  const state = mibo.view?.extensions ?? cached ?? featureDefaults;
  const {directory,rpc}=usePackages();
  const canManage = !!mibo.view?.extensions && mayEditHostSettings(mibo.hostStatus, mibo.active?.instanceId);
  async function toggle(id: string, enabled: boolean, revision?:number) {
    const pairing = mibo.active;
    if (!pairing || !canManage || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = revision===undefined ? await mibo.rpcForPairing(pairing, 'set-extension', [{ instanceId: pairing.instanceId, id, enabled }])
        : (await rpc?.<{enabled:boolean}>({action:"admin",request:{action:"configure",id,revision,enabled}}))?.enabled;
      if (result !== enabled) throw new Error('主机未确认修改，请重新连接后再试。');
      await mibo.refreshView();
      mibo.papers?.requestSync(0);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally { setBusy(false); }
  }
  const matches = (title: string) => title.toLowerCase().includes(query);
  const features = miBoFeatures.filter(item => matches(item.title));
  const shipped = directory?.items.filter(item => item.builtin && matches(item.title)) ?? [];
  if (!features.length && !shipped.length) return empty ? <Text style={styles.hint}>没有匹配的插件、工具或功能</Text> : null;
  return <>
    <Text style={styles.section}>内置功能</Text>
    <View style={styles.card}>
      {features.map(item => {
        const Icon = icons[item.icon];
        return <View key={item.id} style={styles.row}>
          <Icon size={23} color={colors.chatHeaderIcon} />
          <Text style={[styles.title, styles.grow]}>{item.title}</Text>
          <Switch accessibilityLabel={item.title} value={state[item.id]} disabled={!canManage || busy}
            onValueChange={value => void toggle(item.id, value)} />
        </View>;
      })}
      {shipped.map(item=>
        <View key={item.installId} style={styles.row}>
          <PackageIconView name={item.placements[0]?.icon??"Blocks"} size={23}/>
          <Text style={[styles.title,styles.grow]}>{item.title}</Text>
          <Switch accessibilityLabel={item.title} value={item.enabled} disabled={!canManage||busy||!rpc}
            onValueChange={value=>void toggle(item.id,value,item.revision)}/>
        </View>)}
    </View>
    {!canManage && <Text style={styles.hint}>{!mibo.view?.extensions ? '请连接支持扩展的 MiBo 主机。' : '请在管理设备上修改扩展。'}</Text>}
    {!!error && <Text accessibilityRole="alert" style={styles.error}>{error}</Text>}
  </>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.content },
  grid: { flexDirection: 'row', flexWrap: 'wrap', padding: space.s3, width: '100%', maxWidth: 620, alignSelf: 'center' },
  cell: { width: '50%', padding: space.s2 },
  tile: { aspectRatio: 1, width: '100%', backgroundColor: colors.card, borderRadius: 20,
    alignItems: 'center', justifyContent: 'center', gap: space.s3 },
  pressed: { backgroundColor: colors.surfaceHover },
  title: { color: colors.textPrimary, fontSize: fontSize.md, fontWeight: '600' },
  section: { fontSize: fontSize.sm, fontWeight: '600', color: colors.textSecondary, paddingLeft: space.s3, marginTop: space.s6, marginBottom: space.s2 },
  card: { paddingHorizontal: space.s3, backgroundColor: colors.card, borderRadius: radius.lg },
  row: { flexDirection: 'row', alignItems: 'center', minHeight: 54, gap: space.s3 },
  grow: { flex: 1 },
  empty: { alignItems: 'center', width: '100%', gap: space.s3, padding: space.s8 },
  hint: { fontSize: fontSize.body, lineHeight: 22, color: colors.textSecondary },
  error: { color: colors.danger },
});
