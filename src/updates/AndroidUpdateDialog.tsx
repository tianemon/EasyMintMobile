import { useEffect } from 'react';
import { AppState, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/Typography';
import { Button } from '../components/Button';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { fontSize, radius, space, type ThemeColors } from '../theme/tokens';
import { androidDownloader, useAndroidDownload } from './android-download';

const megabytes = (bytes: number) => (Math.max(0, bytes) / 1024 / 1024).toFixed(1);

export function AndroidUpdateDialog({ enabled }: { enabled: boolean }) {
  const view = useAndroidDownload();
  const styles = useThemedStyles(makeStyles);
  const { colors } = useTheme();
  const { download, update, visible, busy, error } = view;
  const active = download?.phase === 'waiting' || download?.phase === 'downloading' || download?.phase === 'verifying';

  useEffect(() => {
    if (!enabled || !androidDownloader.supported) return;
    void androidDownloader.refresh();
    const listener = AppState.addEventListener('change', state => {
      if (state === 'active') void androidDownloader.refresh();
    });
    return () => listener.remove();
  }, [enabled]);
  useEffect(() => {
    if (!enabled || !active) return;
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void androidDownloader.refresh();
    }, 1000);
    return () => clearInterval(timer);
  }, [enabled, active]);

  if (!enabled || !visible) return null;
  const target = download ?? update;
  const ready = download?.phase === 'ready';
  const failed = download?.phase === 'failed';
  const percent = download ? Math.max(0, Math.min(100, Math.floor(download.bytes / download.size * 100))) : 0;
  const status = ready ? '更新已准备就绪'
    : failed ? download.message || '下载失败'
    : download?.phase === 'waiting' ? download.message || '等待网络恢复'
    : active ? (percent === 100 ? '正在校验安装包…' : '正在下载更新')
    : busy ? '正在准备下载…' : '下载已取消';

  return <Modal transparent animationType="fade" onRequestClose={androidDownloader.hide}>
    <View style={styles.overlay}>
      <Pressable style={StyleSheet.absoluteFill} onPress={androidDownloader.hide} accessibilityLabel="关闭更新窗口" />
      <View accessibilityViewIsModal style={styles.card}>
        <Text style={styles.title}>EasyMint {target?.version ?? '更新'}</Text>
        <Text style={styles.status} accessibilityLiveRegion="polite">{status}</Text>
        {active && download && <>
          <View accessibilityRole="progressbar" accessibilityValue={{ now: percent, min: 0, max: 100 }} style={styles.track}>
            <View style={[styles.bar, { width: `${percent}%`, backgroundColor: colors.accent }]} />
          </View>
          <Text style={styles.caption}>{megabytes(download.bytes)} MB / {megabytes(download.size)} MB · {percent}%</Text>
        </>}
        {update?.notes && update.version === target?.version && <ScrollView style={styles.notes}>
          <Text style={styles.caption}>{update.notes}</Text>
        </ScrollView>}
        {!!error && <Text accessibilityLiveRegion="polite" style={styles.error}>{error}</Text>}
        <View style={styles.actions}>
          <Button compact secondary label={ready ? '稍后安装' : '关闭'} onPress={androidDownloader.hide}/>
          {ready ? <Button compact label="立即安装" disabled={busy} onPress={() => void androidDownloader.install()}/>
          : active ? <>
            <Button compact secondary label="取消下载" disabled={busy} onPress={() => void androidDownloader.cancel()}/>
            {download?.wifiOnly && <Button compact label="使用当前网络" disabled={busy} onPress={() => void androidDownloader.retry()}/>}
          </> : <Button compact label="重新下载" disabled={busy || !target} onPress={() => void androidDownloader.retry()}/>}
        </View>
        {!active && !ready && target && <Pressable accessibilityRole="button" onPress={androidDownloader.openBrowser}>
          <Text style={styles.browser}>在浏览器中下载</Text>
        </Pressable>}
      </View>
    </View>
  </Modal>;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  overlay: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: space.s4, backgroundColor: colors.overlay },
  card: { width: '100%', maxWidth: 400, borderRadius: radius.lg, backgroundColor: colors.surface, padding: space.s4, gap: space.s3 },
  title: { fontSize: fontSize.body, fontWeight: '600', color: colors.textPrimary },
  status: { fontSize: fontSize.base, color: colors.textPrimary },
  caption: { fontSize: fontSize.sm, color: colors.textSecondary },
  track: { height: 6, borderRadius: radius.full, backgroundColor: colors.inputField, overflow: 'hidden' },
  bar: { height: '100%', borderRadius: radius.full },
  notes: { maxHeight: 140 },
  error: { fontSize: fontSize.sm, color: colors.danger },
  actions: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: space.s2 },
  browser: { fontSize: fontSize.sm, color: colors.textSecondary, textAlign: 'right' },
});
