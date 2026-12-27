import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Typography';
import type { MiBoCredential } from '../mibo/credential-store';
import type { ThemeColors } from '../theme/tokens';
import { fontSize, radius, space } from '../theme/tokens';
import { useThemedStyles } from '../theme/theme-context';

type MiBoHostsProps = {
  links: MiBoCredential[];
  activeId?: string;
  onSwitch: (instanceId: string) => void;
  onRemove: (instanceId: string) => void;
  onScan: () => void;
};

/**
 * 已配对的 MiBo 主机（设置页里的一个分组，不自己滚动）。
 *
 * 手机可能配了不止一台（家里一台、公司一台），每台只在手机能访问它的网络里连得上；
 * 连不上的那台照常显示它自己的聊天缓存，切换只是换当前主机，不动别的。
 */
export function MiBoHosts({ links, activeId, onSwitch, onRemove, onScan }: MiBoHostsProps) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.group}>
      {links.map((link, index) => {
        const current = link.instanceId === activeId;
        return (
          <View key={link.instanceId}>
            {index > 0 && <View style={styles.divider} />}
            <View style={styles.row}>
              <Pressable style={styles.pick} disabled={current} onPress={() => onSwitch(link.instanceId)}>
                <Text numberOfLines={1} style={styles.host}>{link.url}</Text>
                <Text style={[styles.state, current && styles.stateActive]}>{current ? '当前主机' : '点按切换'}</Text>
              </Pressable>
              <Pressable hitSlop={8} onPress={() => Alert.alert('移除这台主机？', '移除后需要重新扫码配对', [
                { text: '取消', style: 'cancel' },
                { text: '移除', style: 'destructive', onPress: () => onRemove(link.instanceId) },
              ])}>
                <Text style={styles.remove}>移除</Text>
              </Pressable>
            </View>
          </View>
        );
      })}
      {!!links.length && <View style={styles.divider} />}
      <Pressable style={styles.addRow} onPress={onScan} accessibilityRole="button">
        <Text style={styles.add}>扫码连接 MiBo 主机</Text>
        <Text style={styles.addHint}>先连接电脑，再扫电脑「MiBo 设置 → 设备与权限」里的 MiBo 码</Text>
      </Pressable>
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  group: { gap: 0 },
  row: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.s3,
    paddingHorizontal: space.s4, paddingVertical: space.s2,
  },
  pick: { flexGrow: 1, flexShrink: 1, gap: 2 },
  host: { color: colors.textPrimary, fontSize: fontSize.body },
  state: { color: colors.textMuted, fontSize: fontSize.xs },
  stateActive: { color: colors.textPrimary, fontWeight: '600' },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.settingsDivider, marginHorizontal: space.s4 },
  remove: { color: colors.danger, fontSize: fontSize.sm },
  addRow: { minHeight: 52, justifyContent: 'center', gap: 4, paddingHorizontal: space.s4, paddingVertical: space.s3 },
  addHint: { color: colors.textMuted, fontSize: fontSize.xs },
  add: { color: colors.accent, fontSize: fontSize.body, fontWeight: '600' },
});
