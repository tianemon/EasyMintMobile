import { NeutralSwitch as Switch } from './NeutralSwitch';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Text } from './Typography';
import { mobilePetKey } from '../mibo/mobile-pet';
import { useThemedStyles } from '../theme/theme-context';
import { MiBoSettingLabel } from '../screens/MiBoHosts';
import { space, type ThemeColors } from '../theme/tokens';

export function MiBoMotionSetting({ deviceId }: { deviceId: string }) {
  const styles = useThemedStyles(makeStyles);
  const [enabled, setEnabled] = useState<boolean>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    void SecureStore.getItemAsync(mobilePetKey(deviceId)).then(v => {
      if (current) setEnabled(v === '1');
    }).catch(() => { if (current) setError('未能读取本机偏好'); });
    return () => { current = false; };
  }, [deviceId]);

  async function update(value:boolean) {
    setSaving(true);
    try {
      await SecureStore.setItemAsync(mobilePetKey(deviceId), value ? '1' : '0');
      setEnabled(value); setError('');
    } catch { setError('本机偏好未保存'); }
    finally { setSaving(false); }
  }
  return <View>
    <View style={styles.row}>
      <MiBoSettingLabel title="聊天动作" detail="允许 MiBo 在这台手机的前台聊天和通话中做动作。关闭后仍可接收文件。"/>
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
