import { NeutralSwitch as Switch } from './NeutralSwitch';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Text } from './Typography';
import { mobilePetKey } from '../mibo/mobile-pet';
import { useThemedStyles } from '../theme/theme-context';
import { MiBoSettingLabel } from '../screens/MiBoHosts';
import { space, type ThemeColors } from '../theme/tokens';

export function MiBoMotionSetting({ deviceId, enabled, onSaved }: { deviceId: string; enabled?:boolean; onSaved?:(value:boolean)=>void }) {
  const styles = useThemedStyles(makeStyles);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  async function update(value:boolean) {
    setSaving(true);
    try {
      await SecureStore.setItemAsync(mobilePetKey(deviceId), value ? '1' : '0');
      onSaved?.(value); setError('');
    } catch { setError('本机偏好未保存'); }
    finally { setSaving(false); }
  }
  return <View>
    <View style={styles.row}>
      <MiBoSettingLabel title="聊天动作" detail="允许 MiBo 在这台手机的前台聊天和通话中做动作。开启后可更换形象、让头像跟随形象。关闭后仍可接收文件。"/>
      <Switch accessibilityLabel="聊天动作" value={enabled === true}
        disabled={saving || enabled === undefined} onValueChange={value => void update(value)} />
    </View>
    {!!error && <Text accessibilityRole="alert" style={styles.note}>{error}</Text>}
  </View>;
}

const makeStyles = (c:ThemeColors) => StyleSheet.create({
  row:{ minHeight:52, paddingHorizontal:space.s4, paddingVertical:space.s2,
    flexDirection:'row', alignItems:'center', justifyContent:'space-between', gap:space.s2 },
  note:{ paddingHorizontal:space.s4, paddingBottom:space.s3, fontSize:13, lineHeight:19, color:c.fail },
});
