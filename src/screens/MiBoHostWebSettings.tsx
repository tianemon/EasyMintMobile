import { CredentialInput } from '../components/CredentialInput';
import { uiCopy } from '../components/ui-copy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Typography';
import { Button } from '../components/Button';
import { useThemedStyles } from '../theme/theme-context';
import { fontSize, radius, space, type ThemeColors } from '../theme/tokens';

const providers = {
  deepseek: 'DeepSeek', tavily: 'Tavily', baidu: '百度千帆', doubao: '火山豆包', off: '关闭',
} as const;
type Search = Exclude<keyof typeof providers, 'off'>;
type Extract = Exclude<Search, 'baidu'> | 'off';
const searchOptions: readonly Search[] = ['deepseek', 'tavily', 'baidu', 'doubao'];
const extractOptions: readonly Extract[] = ['deepseek', 'tavily', 'doubao', 'off'];
type Status = { instanceId: string; revision: string; provider: Search; fetchProvider: Extract;
  configured: Record<Search, boolean> };

export function MiBoHostWebSettings({ instanceId, manage, rpcForHost }: {
  instanceId?: string;
  manage: boolean;
  rpcForHost: <T>(id: string | undefined, method: string, args?: unknown[]) => Promise<T> | undefined;
}) {
  const styles = useThemedStyles(makeStyles);
  const [saved, setSaved] = useState<Status>();
  const [search, setSearch] = useState<Search>('tavily');
  const [extract, setExtract] = useState<Extract>('tavily');
  const [drafts, setDrafts] = useState<Partial<Record<Search, string>>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ target: Search | "routing"; error?: string; text?: string }>();
  const [operation, setOperation] = useState<Search | "routing">();
  const stamp = useRef(0);
  const saving = useRef(false);

  const load = useCallback(async () => {
    const request = ++stamp.current;
    setSaved(undefined); setDrafts({}); setError(''); setBusy(false); setFeedback(undefined); setOperation(undefined);
    if (!manage || !instanceId) return;
    try {
      const view = await rpcForHost<Status>(instanceId, 'host-web-settings');
      if (request !== stamp.current) return;
      if (!view || view.instanceId !== instanceId) throw new Error();
      setSaved(view); setSearch(view.provider); setExtract(view.fetchProvider);
    } catch {
      if (request === stamp.current) setError('主机联网配置读取失败，请检查连接和主机版本');
    }
  }, [instanceId, manage, rpcForHost]);
  useEffect(() => { void load(); return () => { ++stamp.current; }; }, [load]);

  const routingChanged = Boolean(saved && (saved.provider !== search || saved.fetchProvider !== extract));
  async function save(keyProvider?: Search) {
    if (!saved || !manage || saving.current || saved.instanceId !== instanceId) return;
    const key = keyProvider ? drafts[keyProvider]?.trim() : undefined;
    if (keyProvider ? !key : !routingChanged) return;
    const request = ++stamp.current, target = keyProvider ?? "routing";
    const binding = { instanceId, revision: saved.revision };
    const patch = keyProvider && key ? { ...binding, action: "saveKey", provider: keyProvider, key }
      : { ...binding, provider: search, fetchProvider: extract, keys: {} };
    saving.current = true; setBusy(true); setOperation(target); setError(''); setFeedback(undefined);
    try {
      const view = await rpcForHost<Status>(instanceId, 'save-host-web-settings', [patch]);
      if (stamp.current !== request) return;
      if (!view || view.instanceId !== instanceId) throw new Error('主机已切换，未确认保存');
      setSaved(view);
      if (keyProvider) setDrafts(previous => ({ ...previous, [keyProvider]: '' }));
      else { setSearch(view.provider); setExtract(view.fetchProvider); }
      setFeedback({ target, text: keyProvider ? 'API Key 已保存' : '服务选择已保存' });
    } catch (reason) {
      if (stamp.current === request) setFeedback({ target, error: reason instanceof Error ? reason.message : '保存失败' });
    } finally {
      saving.current = false;
      if (stamp.current === request) { setBusy(false); setOperation(undefined); }
    }
  }

  const result = (target: Search | "routing") => feedback?.target === target
    ? <Text accessibilityLiveRegion="polite" style={feedback.error ? styles.error : styles.hint}>{feedback.error ?? feedback.text}</Text>
    : null;

  const select = <T extends keyof typeof providers,>(options: readonly T[], current: T, onChange: (value: T) => void) =>
    <View style={styles.options}>{options.map(value =>
      <Pressable accessibilityRole="radio" accessibilityState={{ selected: value === current, disabled: busy }}
        key={value} disabled={busy} onPress={() => { setError(''); onChange(value); }}
        style={[styles.option, value === current && styles.selected]}>
        <Text style={styles.label}>{providers[value]}</Text>
      </Pressable>,
    )}</View>;

  return <View style={styles.section}>
    {!manage ? <Text style={styles.hint}>请在管理设备上修改 MiBo 主机设置</Text> : <>
      <Text style={styles.hint}>配置只保存到当前 MiBo 主机</Text>
      {saved ? <>
        <Text style={styles.label}>联网搜索</Text>
        {select<Search>(searchOptions, search, setSearch)}
        <Text style={styles.label}>网页抓取</Text>
        {select<Extract>(extractOptions, extract, setExtract)}
        {extract === search && <Text style={styles.hint}>两项服务共用一个 API Key</Text>}
        {routingChanged && <Button label={operation === "routing" ? '保存中…' : '保存服务选择'} disabled={busy} onPress={() => void save()} />}
        {result("routing")}
        {searchOptions.map(id => <View key={id}>
          <Text style={styles.label}>{providers[id]} API Key · {saved.configured[id] ? '已配置' : '未配置'}</Text>
          <View style={styles.keyRow}>
            <CredentialInput inline configured={saved.configured[id]} style={styles.field} placeholderTextColor={styles.hint.color}
              accessibilityLabel={providers[id] + ' API Key'} placeholder="输入新的 API Key"
              autoCapitalize="none" autoCorrect={false} maxLength={512} editable={!busy}
              value={drafts[id] ?? ''} onChangeText={key => setDrafts(previous => ({ ...previous, [id]: key }))} />
            <Button secondary label={operation === id ? '保存中…' : '保存'} disabled={busy || !drafts[id]?.trim()} onPress={() => void save(id)} />
          </View>
          {result(id)}
        </View>)}
      </> : error && <Button label="重试" secondary onPress={() => void load()} />}
    </>}
    {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{uiCopy(error)}</Text>}
  </View>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  section: { paddingHorizontal: space.s4, paddingBottom: space.s4, gap: space.s2 },
  label: { color: colors.textPrimary, fontSize: fontSize.body },
  hint: { color: colors.textSecondary, fontSize: fontSize.sm },
  error: { color: colors.fail, fontSize: fontSize.sm },
  keyRow: { flexDirection: "row", gap: space.s2, alignItems: "center", marginTop: space.s2 },
  field: { flex: 1, minWidth: 0, minHeight: 44, paddingHorizontal: space.s3, backgroundColor: colors.settingsKeyBg, borderRadius: radius.lg, color: colors.textPrimary },
  options: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s2 },
  option: { minHeight: 44, justifyContent: 'center', borderWidth: 1, borderColor: colors.divider, paddingHorizontal: space.s3, borderRadius: radius.lg },
  selected: { backgroundColor: colors.selectedRowBg },
});
