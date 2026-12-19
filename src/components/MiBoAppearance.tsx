import { useEffect, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './Typography';
import { MiBoPreview } from './MiBoActor';
import { mobilePetKey } from '../mibo/mobile-pet';
import { useThemedStyles } from '../theme/theme-context';
import { radius, type ThemeColors } from '../theme/tokens';

const upcoming = ['活力', '加班', '搬砖', '教师', '猫娘'];
type Props = { deviceId:string; working:boolean };

/** Local only. The separate desktop style editor remains a privileged host setting. */
export function MiBoAppearance(props: Props) {
  const [open, setOpen] = useState(false);
  return open ? <View style={{ width:84, height:91 }}>
    <MiBoAppearanceSheet {...props} onClose={() => setOpen(false)} />
  </View> : <MiBoPreview working={props.working} onSelect={() => setOpen(true)} />;
}

export function MiBoAppearanceSheet({ deviceId, working, onClose }: Props & { onClose:()=>void }) {
  const styles = useThemedStyles(makeStyles);
  const { bottom } = useSafeAreaInsets();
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
  const dismiss = () => { if (!saving) onClose(); };
  return <Modal visible transparent animationType="fade" onRequestClose={dismiss}>
    <View style={styles.overlay}>
      <Pressable style={StyleSheet.absoluteFill} onPress={dismiss} accessibilityLabel="关闭本机形象" />
      <ScrollView style={styles.sheet} contentContainerStyle={{ paddingBottom:bottom + 16 }}>
        <View style={styles.row}>
          <Text accessibilityRole="header" style={styles.heading}>本机形象</Text>
          <Pressable disabled={saving} onPress={dismiss} hitSlop={10} accessibilityRole="button">
            <Text style={styles.link}>完成</Text>
          </Pressable>
        </View>
        <View style={styles.selected}>
          <MiBoPreview working={working} />
          <View><Text style={styles.label}>女仆 · 已使用</Text>
            <Text style={styles.note}>已内置，轻点试试挥手</Text></View>
        </View>
        <View style={styles.grid}>
          {upcoming.map(name => <View key={name} accessible accessibilityLabel={name + '，即将上线'}
            accessibilityState={{disabled:true}} style={styles.future}>
            <Text style={styles.label}>{name}</Text><Text style={styles.note}>即将上线</Text>
          </View>)}
        </View>
        <View style={styles.row}>
          <Text style={styles.label}>允许 MiBo 在聊天中做动作</Text>
          <Switch accessibilityLabel="允许 MiBo 在聊天中做动作" value={enabled === true}
            disabled={saving || enabled === undefined} onValueChange={value => void update(value)} />
        </View>
        <Text style={styles.note}>仅此配对的手机前台聊天和通话可用，跟随当前对话，不改变电脑形象。接文件不受此开关影响</Text>
        {!!error && <Text accessibilityRole="alert" style={styles.note}>{error}</Text>}
      </ScrollView>
    </View>
  </Modal>;
}

const makeStyles = (c:ThemeColors) => StyleSheet.create({
  overlay:{ flex:1, backgroundColor:c.overlay, justifyContent:'flex-end' },
  sheet:{ flexGrow:0, maxHeight:'90%', paddingHorizontal:20, backgroundColor:c.sheetBg,
    borderTopLeftRadius:radius.lg, borderTopRightRadius:radius.lg },
  row:{ flexDirection:'row', alignItems:'center', justifyContent:'space-between', gap:8, paddingVertical:16 },
  heading:{ fontSize:18, fontWeight:'600', color:c.sheetText },
  link:{ fontSize:16, color:c.accent },
  selected:{ flexDirection:'row', gap:16, alignItems:'center', padding:10, borderWidth:1,
    borderColor:c.accent, borderRadius:radius.lg, marginBottom:10 },
  label:{ fontSize:15, fontWeight:'500', flexShrink:1, color:c.sheetText },
  note:{ marginTop:4, fontSize:13, lineHeight:19, color:c.textMuted },
  grid:{ flexDirection:'row', flexWrap:'wrap', gap:8 },
  future:{ width:'31%', alignItems:'center', paddingVertical:12, backgroundColor:c.surfaceAlt, borderRadius:radius.lg },
});
