import { useLayoutEffect, useRef, useState } from 'react';
import { Platform, View } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { Button } from '../components/Button';
import { Text } from '../components/Typography';
import { screenshotDraft, screenshotFields, type ScanLine } from '../mibo/channel-screenshot';
import type { Channel, ChannelDraft } from '../mibo/host-connections';
import { fontSize, space } from '../theme/tokens';
import { useTheme } from '../theme/theme-context';

const scanner = Platform.OS === 'android' && requireOptionalNativeModule<{ pickAndRead(): Promise<ScanLine[] | null> }>('ConnectionOcr');
type Props = { channel: Channel; draft: ChannelDraft; disabled: boolean; onFill: (values: Record<string, string>) => void };
export function ConnectionScreenshot(props: Props) {
  const { colors } = useTheme();
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const latest = useRef<Props | undefined>(props);
  useLayoutEffect(() => { latest.current = props; return () => { latest.current = undefined; }; }, [props]);
  const keys = screenshotFields(props.channel.id, props.channel.fields);
  if (!keys.length) return null;
  async function pick() {
    if (!scanner || busy || props.disabled) return;
    setBusy(true); setStatus('');
    try {
      const rows = await scanner.pickAndRead();
      const now = latest.current;
      if (!rows || !now || now.disabled || now.channel.revision !== props.channel.revision) return;
      const patch = screenshotDraft(now.channel.id, now.channel.fields, rows, now.draft.values, now.draft.clearSecrets);
      const n = Object.keys(patch).length;
      if (n) now.onFill({ ...now.draft.values, ...patch });
      setStatus(n ? '已填入 ' + n + ' 项，请核对后保存，其余项可手动填写' : '没有可安全填入的空白项，请检查遮挡、重复或已填内容');
    } catch {
      if (latest.current) setStatus('未能识别，请裁剪后重试或手动填写');
    } finally {
      if (latest.current) setBusy(false);
    }
  }
  return <View style={{ gap: space.s2 }}>
    {scanner && <Button compact secondary label={busy ? '正在本机识别…' : '从截图填写'} disabled={props.disabled || busy} onPress={() => void pick()} />}
    <Text accessibilityLiveRegion="polite" style={{ color: colors.textSecondary, fontSize: fontSize.sm }}>
      {scanner ? status || '仅在本机识别未打码的字段，不上传截图，不自动保存' : '当前版本不支持本机识图，请手动填写'}
    </Text>
  </View>;
}
