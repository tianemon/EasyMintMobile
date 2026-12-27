import { NeutralSwitch as Switch } from './NeutralSwitch';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { Text } from './Typography';
import { mobilePetKey } from '../mibo/mobile-pet';
import { useThemedStyles } from '../theme/theme-context';
import type { ThemeColors } from '../theme/tokens';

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
  return <View style={styles.section}>
    <View style={styles.row}>
      <Text style={styles.label}>允许 MiBo 在聊天中做动作</Text>
      <Switch accessibilityLabel="允许 MiBo 在聊天中做动作" value={enabled === true}
        disabled={saving || enabled === undefined} onValueChange={value => void update(value)} />
    </View>
    <Text style={styles.note}>仅在本机前台聊天和通话时生效，不影响接收文件。</Text>
    {!!error && <Text accessibilityRole="alert" style={styles.note}>{error}</Text>}
  </View>;
}

const makeStyles = (c:ThemeColors) => StyleSheet.create({
  section: { padding:16 },
  row:{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', gap:8 },
  label:{ fontSize:15, fontWeight:'500', flexShrink:1, color:c.textPrimary },
  note:{ marginTop:4, fontSize:13, lineHeight:19, color:c.textMuted },
});
