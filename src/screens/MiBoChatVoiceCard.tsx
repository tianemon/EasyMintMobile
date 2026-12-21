import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { MarkdownView } from '../components/markdown/MarkdownView';
import { Text } from '../components/Typography';
import { ChevronUp, Phone } from 'lucide-react-native';
import { ChevronIcon } from '../components/icons';
import { formatVoiceTranscript, type MobileVoiceLine } from '../mibo/voice-transcript';
import type { MobileVoiceCard } from '../mibo/voice-cards';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { fontSize, radius, space, type ThemeColors } from '../theme/tokens';

type Rpc = <T>(method: string, args?: unknown[]) => Promise<T> | undefined;
type Detail = { queryPending?:boolean; fragments: MobileVoiceLine[]; queryResults?: { text: string }[] };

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
    if (pending.current || (detail&&!detail.queryPending)) return;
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
  useEffect(()=>{if(open&&detail?.queryPending)void load();},[card,open]);
  const heading = <>
    <Phone size={17} viewBox="-6 -6 36 36" color={colors.textSecondary} strokeWidth={2.4}
      style={{ transform: [{ rotate: '135deg' }] }} accessible={false} />
    <Text style={styles.meta}>{time}</Text><Text style={styles.title}>通话结束</Text>
  </>;
  const toggle = () => {
    setOpen(!open);
    if (!open) void load();
  };
  return <View style={styles.frame}>
    <View style={[styles.card, open && styles.expanded]}>
      {card.count > 0 ? <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }}
        accessibilityLabel={time + '，通话结束，' + (open ? '收起完整转写' : '展开完整转写')}
        style={[styles.heading, styles.toggle]} onPress={toggle}>
        {heading}
        <ChevronIcon size={13} direction={open ? 'down' : 'right'} color={colors.textSecondary} />
      </Pressable> : <View style={styles.heading}>{heading}</View>}
      {!!card.summary && <MarkdownView variant="mibo" text={card.summary} />}
      {!!card.queryPreview&&(!open||!detail?.queryResults?.length)&&<>
        <Text style={styles.title}>通话中取得的答复</Text>
        <MarkdownView variant="mibo" text={card.queryPreview} />
      </>}
      {card.count > 0 && !card.complete && <Text style={styles.meta}>转写可能不全</Text>}
      {open && (failed ? <Pressable accessibilityRole="button" onPress={() => void load()} style={styles.toggle}>
        <Text style={styles.meta}>读取失败，点此重试</Text>
      </Pressable> : detail ? <>
        <Text selectable style={styles.body}>{formatVoiceTranscript(detail.fragments)}</Text>
        {!!detail.queryResults?.length && <>
          <Text style={styles.title}>通话中取得的答复</Text>
          {detail.queryResults.map((result, index) => <MarkdownView key={index} variant="mibo" text={result.text} />)}
        </>}
      </> : <ActivityIndicator style={styles.loading} size="small" color={colors.accent} accessibilityLabel="正在读取转写" />)}
      {open && <Pressable accessibilityRole="button" accessibilityLabel="收起完整转写"
        style={[styles.footer, styles.toggle]} onPress={() => setOpen(false)}>
        <ChevronUp size={13} color={colors.textSecondary} accessible={false} />
        <Text style={styles.meta}>收起转写</Text>
      </Pressable>}
    </View>
  </View>;
}
const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  frame: { alignItems: 'flex-start', paddingBottom: space.s3 },
  card: { maxWidth: '76%', paddingHorizontal: space.s3, paddingVertical: space.s2, gap: space.s1,
    backgroundColor: colors.agentBubbleBg, borderRadius: radius.lg },
  expanded: { width: '88%', maxWidth: '88%' },
  heading: { flexDirection: 'row', alignItems: 'center', gap: space.s2, flexWrap: 'wrap' },
  title: { color: colors.textPrimary, fontSize: fontSize.caption, fontWeight: '600' },
  meta: { color: colors.textSecondary, fontSize: fontSize.caption },
  body: { color: colors.textPrimary, fontSize: fontSize.base, lineHeight: 23 },
  toggle: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: space.s2 },
  footer: { alignSelf: 'flex-start' },
  loading: { alignSelf: 'flex-start' },
});
