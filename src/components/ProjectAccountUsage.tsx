import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from './Typography';
import { useThemedStyles } from '../theme/theme-context';
import { fontSize, space, type ThemeColors } from '../theme/tokens';
import { formatUsageRow, usageLabel, type MobileAccountUsage } from '../session/account-usage';

const failureText: Record<Extract<MobileAccountUsage, {ok: false}>['reason'], string> = {
  unsupported: '当前供应商不支持查询额度',
  auth: '请在电脑上检查供应商登录或密钥',
  rateLimit: '查询太频繁，请稍后重试',
  unavailable: '暂时查不到额度',
  invalid: '供应商未返回可用额度',
  changed: '供应商已切换，请重新打开会话',
};

export function ProjectAccountUsage({providerName, read}: {providerName: string; read: () => Promise<MobileAccountUsage>}) {
  const styles = useThemedStyles(makeStyles);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<MobileAccountUsage>();
  useEffect(() => {
    let active = true;
    setResult(undefined);
    void read().then(usage => { if (active) setResult(usage); }, () => {
      if (active) setResult({ok:false,reason:'unavailable'});
    });
    return () => { active = false; };
  }, [attempt, read]);
  return <View style={styles.panel}>
    <Text numberOfLines={1} style={styles.title}>{providerName} · 余额与额度</Text>
    {!result ? <Text accessibilityLiveRegion="polite" style={styles.note}>正在查询</Text>
      : result.ok ? <ScrollView style={styles.rows} keyboardShouldPersistTaps="handled">
        {result.rows.map((row, index) => <View key={index} style={styles.row}>
          <View style={styles.label}>
            <Text style={styles.text}>{usageLabel(row)}</Text>
            {!!row.resetAt && <Text style={styles.note}>重置 {new Date(row.resetAt).toLocaleString([], {month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'})}</Text>}
          </View>
          <Text style={styles.text} selectable>{formatUsageRow(row)}</Text>
        </View>)}
      </ScrollView> : <View style={styles.row}>
        <Text accessibilityLiveRegion="polite" style={[styles.note, styles.label]}>{failureText[result.reason]}</Text>
        {['unavailable','invalid','rateLimit'].includes(result.reason) &&
          <Pressable accessibilityRole="button" style={styles.retry} onPress={() => setAttempt(prev => prev + 1)}>
            <Text style={styles.retryText}>重试</Text>
          </Pressable>}
      </View>}
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  panel: { paddingHorizontal: space.s3, paddingVertical: space.s2 },
  title: { color: colors.textSecondary, fontSize: fontSize.caption, fontWeight: '600', marginBottom: space.s1 },
  rows: { maxHeight: 178 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, minHeight: 38, paddingVertical: 4 },
  label: { flex: 1 },
  text: { color: colors.textPrimary, fontSize: fontSize.sm },
  note: { color: colors.textSecondary, fontSize: fontSize.caption },
  retry: { minHeight: 40, paddingHorizontal: 10, justifyContent: 'center' },
  retryText: { color: colors.accent, fontSize: fontSize.sm },
});
