import { showDialog } from '../components/dialogs';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Typography';
import type { MiBoCredential } from '../mibo/credential-store';
import type { ThemeColors } from '../theme/tokens';
import { fontSize, radius, space } from '../theme/tokens';
import { ArrowRightLeft, Check, ScanLine, CircleHelp } from "lucide-react-native";
import { useTheme, useThemedStyles } from '../theme/theme-context';

export function MiBoHelp({ title, detail }: { title: string; detail: string }) {
  const { colors } = useTheme();
  return <Pressable accessibilityRole="button" accessibilityLabel={title+'说明'}
    onPress={() => showDialog(title, detail)}
    style={({pressed})=>({width:40,minHeight:44,alignItems:'center',justifyContent:'center',opacity:pressed?0.55:1})}>
    <CircleHelp size={17} color={colors.textSecondary} />
  </Pressable>;
}

export function MiBoSettingLabel({ title, detail }: { title: string; detail: string }) {
  const { colors } = useTheme();
  return <View style={{flexDirection:'row',alignItems:'center',flexShrink:1}}>
    <Text style={{fontSize:fontSize.base,color:colors.textPrimary,flexShrink:1}}>{title}</Text>
    <MiBoHelp title={title} detail={detail}/>
  </View>;
}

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
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.group}>
      {links.map(link => {
        const current = link.instanceId === activeId;
        return (
          <View key={link.instanceId} style={styles.row}>
              <Pressable style={({pressed})=>[styles.pick,pressed && styles.pressed]} disabled={current}
                accessibilityRole={current?'text':'button'} accessibilityLabel={(current?'当前主机 ':'切换到 ')+link.url}
                onPress={() => onSwitch(link.instanceId)}>
                <Text numberOfLines={1} ellipsizeMode="middle" style={styles.host}>{link.url}</Text>
                <View style={[styles.action,!current && styles.switch]}>
                  {current?<Check size={15} color={colors.textSecondary}/>:<ArrowRightLeft size={15} color={colors.accent}/>}
                  <Text style={[styles.state,!current && styles.switchText]}>{current ? '当前' : '切换'}</Text>
                </View>
              </Pressable>
              <Pressable hitSlop={8} onPress={() => showDialog('移除这台主机？', '移除后需要重新扫码配对', [
                { text: '取消', style: 'cancel' },
                { text: '移除', style: 'destructive', onPress: () => onRemove(link.instanceId) },
              ])}>
                <Text style={styles.remove}>移除</Text>
              </Pressable>
          </View>
        );
      })}

      <View style={styles.row}>
        <Pressable style={({pressed})=>[styles.addRow,pressed && styles.pressed]} onPress={onScan} accessibilityRole="button">
          <ScanLine size={20} color={colors.accent}/>
          <Text style={styles.add}>扫码连接 MiBo 主机</Text>
        </Pressable>
        <MiBoHelp title="扫码连接 MiBo 主机" detail="先在「项目」里连接电脑，再打开电脑的「设置 → MiBo → 主机与设备 → 手机扫码连接」。扫这里的二维码，在电脑上确认即可。"/>
      </View>
    </View>
  );
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  group: { gap: 0 },
  row: {
    minHeight: 52, flexDirection: 'row', alignItems: 'center', gap: space.s3,
    paddingHorizontal: space.s4, paddingVertical: space.s2,
  },
  pick: { flex:1, minHeight:44, flexDirection:'row',alignItems:'center',gap:space.s2,borderRadius:radius.lg },
  pressed:{opacity:0.55},
  action:{flexDirection:'row',alignItems:'center',gap:4,paddingHorizontal:space.s2,minHeight:34},
  switch:{backgroundColor:colors.successSoft,borderRadius:radius.lg},
  switchText:{color:colors.accent,fontWeight:'600'},
  host: { flex:1,color: colors.textPrimary, fontSize: fontSize.body },
  state: { color: colors.textSecondary, fontSize: fontSize.sm },
  remove: { color: colors.danger, fontSize: fontSize.sm },
  addRow: { flex:1,minHeight:44,flexDirection:'row',alignItems:'center',gap:space.s2 },
  add: { color: colors.accent, fontSize: fontSize.body, fontWeight: '600' },
});
