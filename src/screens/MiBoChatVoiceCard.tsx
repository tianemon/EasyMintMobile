import { useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Typography';
import Svg, { Path } from 'react-native-svg';
import { ChevronIcon } from '../components/icons';
import { formatVoiceTranscript, type MobileVoiceLine } from '../mibo/voice-transcript';
import type { MobileVoiceCard } from '../mibo/voice-cards';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { fontSize, radius, space, type ThemeColors } from '../theme/tokens';

type Rpc = <T>(method: string, args?: unknown[]) => Promise<T> | undefined;
type Detail = { fragments: MobileVoiceLine[]; queryResults?: { text: string }[] };

export function MiBoChatVoiceCard({ card, rpc }: { card: MobileVoiceCard; rpc: Rpc }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [open, setOpen] = useState(false);
  const [detail, setDetail] = useState<Detail>();
  const [failed, setFailed] = useState(false);
  const pending = useRef(false);
  const seconds = Math.floor(Math.max(0, (card.endedAt ?? card.started) - card.started) / 1000);
  const time = card.endedAt === undefined ? new Date(card.started).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    : [Math.floor(seconds / 60), seconds % 60].map(value => String(value).padStart(2, '0')).join(':');
  async function load() {
    if (pending.current || detail) return;
    pending.current = true;
    setFailed(false);
    try {
      const value = await rpc<Detail>('voice-alpha-history', [{ kind: 'detail', id: card.id }]);
      if (!value) throw new Error();
      setDetail(value);
    } catch {
      setFailed(true);
    } finally {
      pending.current = false;
    }
  }
  return <View style={styles.frame}>
    <View style={styles.card}>
      <View style={styles.heading}>
        <Svg width={17} height={17} viewBox="-6 -6 36 36" fill="none" stroke={colors.textSecondary} strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" accessible={false}>
          <Path transform="rotate(135 12 12)" d="M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384" />
        </Svg>
        <Text style={styles.meta}>{time}</Text><Text style={styles.title}>通话结束</Text>
      </View>
      {!!card.summary && <Text selectable style={styles.body}>{card.summary}</Text>}
      {card.count > 0 && !card.complete && <Text style={styles.meta}>转写可能不全</Text>}
      {card.count > 0 && <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.toggle}
        onPress={() => { setOpen(!open); if (!open) void load(); }}>
        <ChevronIcon size={13} direction={open ? 'down' : 'right'} color={colors.textSecondary} />
        <Text style={styles.meta}>完整转写</Text>
      </Pressable>}
      {open && (failed ? <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.toggle}>
        <Text style={styles.meta}>读取失败，点此重试</Text>
      </Pressable> : detail ? <>
        <Text selectable style={styles.body}>{formatVoiceTranscript(detail.fragments)}</Text>
        {!!detail.queryResults?.length && <>
          <Text style={styles.title}>通话中取得的答复</Text>
          {detail.queryResults.map((result, index) => <Text selectable key={index} style={styles.body}>{result.text}</Text>)}
        </>}
      </> : <ActivityIndicator style={styles.loading} size="small" color={colors.accent} accessibilityLabel="正在读取转写" />)}
    </View>
  </View>;
}
const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  frame: { alignItems: 'flex-start', paddingBottom: space.s3 },
  card: { width: '88%', paddingHorizontal: space.s4, paddingVertical: space.s3, gap: space.s2,
    backgroundColor: colors.agentBubbleBg, borderRadius: radius.lg },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  title: { color: colors.textPrimary, fontSize: fontSize.caption, fontWeight: '600' },
  meta: { color: colors.textSecondary, fontSize: fontSize.caption },
  body: { color: colors.textPrimary, fontSize: fontSize.base, lineHeight: 23 },
  toggle: { minHeight: 36, flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  loading: { alignSelf: 'flex-start' },
});
