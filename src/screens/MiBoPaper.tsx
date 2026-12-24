import { Asset } from 'expo-asset';
import { isDevice } from 'expo-device';
import * as FileSystem from 'expo-file-system/legacy';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, Keyboard, Modal, Pressable, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { BookHeart, Ellipsis, NotebookPen } from 'lucide-react-native';
import { HeaderAction, HEADER_ACTION_ICON_SIZE } from '../components/Header';
import { Text } from '../components/Typography';
import { exportDelivery, saveDelivery } from '../mibo/delivery';
import type { Command, PaperClient, PaperView } from '../mibo/paper/client';
import type { Section } from '../mibo/paper/model';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { radius, type ThemeColors } from '../theme/tokens';

const editorOrigin = 'https://mibo-paper.invalid/';
async function readEditor() {
  const local = await Asset.fromModule(require('../../assets/mibo-pages.html')).downloadAsync();
  if (!local.localUri) throw new Error('无法读取本机编辑器');
  return FileSystem.readAsStringAsync(local.localUri);
}

export function MiBoMore({ top, onOpen }: { top: number; onOpen: (key: Section) => void }) {
  const { colors } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const [open, set] = useState(false);
  return (
    <>
      <HeaderAction
        label="更多"
        onPress={() => {
          Keyboard.dismiss();
          set(true);
        }}
        chatIcon={(color) => <Ellipsis color={color} size={HEADER_ACTION_ICON_SIZE} strokeWidth={2} />}
      />
      {open && (
        <Modal transparent animationType="fade" statusBarTranslucent visible onRequestClose={() => set(false)}>
          <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="收起更多" onPress={() => set(false)} />
          <View style={[styles.menu, { top }]} accessibilityViewIsModal>
            {(['notes', 'journal'] as const).map((section) => {
              const Icon = section === 'notes' ? NotebookPen : BookHeart;
              const label = section === 'notes' ? '笔记' : '手账';
              return (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={label}
                  key={section}
                  style={({ pressed }) => [styles.item, pressed && styles.pressed]}
                  onPress={() => {
                    set(false);
                    onOpen(section);
                  }}
                >
                  <Icon size={24} color={section === 'notes' ? colors.accent : colors.warning} strokeWidth={1.8} />
                  <Text style={styles.label}>{label}</Text>
                </Pressable>
              );
            })}
          </View>
        </Modal>
      )}
    </>
  );
}

type Props = {
  client?: PaperClient;
  section: Section;
  supported?: boolean;
  close: () => void;
  back: RefObject<(() => boolean) | null>;
  jump?: { id: string; item: string };
};
function sectionView(view: PaperView, section: Section) {
  const items = view.items.filter(
    (item) => (item.doc.kind === 'note' || item.doc.kind === 'folder') === (section === 'notes'),
  );
  const ids = new Set(items.map((i) => i.id));
  return { ...view, items, pending: view.pending.filter((req) => ids.has(req.page)) };
}
export function MiBoPaper({ client, section, supported, close, back, jump }: Props) {
  const { colors, effectiveMode } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const web = useRef<WebView>(null);
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const shown = useRef<PaperView | undefined>(undefined);
  const [epoch, setEpoch] = useState(0);
  const appearance = useMemo(
    () => ({
      dark: effectiveMode === 'dark',
      colors: {
        'text-primary': colors.textPrimary,
        'text-secondary': colors.textSecondary,
        'text-muted': colors.textMuted,
        'text-inverse': colors.textInverse,
        card: colors.card,
        content: colors.content,
        'surface-alt': colors.surfaceAlt,
        'surface-hover': colors.surfaceHover,
        accent: colors.accent,
        'accent-hover': colors.accentHover,
        'accent-bg': colors.successSoft,
        'accent-high': colors.infoSoft,
        warning: colors.warning,
        'warning-bg': colors.surfaceAlt,
      },
    }),
    [colors, effectiveMode],
  );
  const source = useMemo(() => (html ? { html, baseUrl: editorOrigin } : undefined), [html]);
  const emit = useCallback((value: unknown) => {
    const payload = JSON.stringify(value)
      .replace(/\u2028/g, '\\u2028')
      .replace(/\u2029/g, '\\u2029');
    web.current?.injectJavaScript('window.receivePaper?.(' + payload + ');true;');
  }, []);
  useEffect(() => {
    let live = true;
    void readEditor()
      .then((body) => {
        if (live) setHtml(body);
      })
      .catch((reason) => {
        if (live) setError(String(reason));
      });
    return () => {
      live = false;
    };
  }, [epoch]);
  useEffect(() => {
    if (!client || !loaded || error) return;
    // Keep keystrokes local to the active document. The keyboard bridge does
    // not need another copy of every unchanged page on each autosave.
    const push = () => {
      const view = sectionView(client.view(), section);
      const old = new Map(shown.current?.items.map((item) => [item.id, item]));
      const items = view.items.filter((item) => {
        const prior = old.get(item.id);
        return (
          !prior ||
          prior.doc !== item.doc ||
          prior.pending !== item.pending ||
          prior.rev !== item.rev ||
          prior.conflict !== item.conflict
        );
      });
      shown.current = view;
      emit({ type: 'view', view: { ...view, items }, order: view.items.map((item) => item.id) });
    };
    const off = client.subscribe(push);
    back.current = () => {
      emit({ type: 'back' });
      return true;
    };
    push();
    return () => {
      off();
      back.current = null;
    };
  }, [client, back, emit, error, loaded, section]);
  useEffect(() => {
    if (loaded) emit({ type: 'appearance', appearance });
  }, [emit, appearance, loaded]);
  async function onMessage(event: WebViewMessageEvent) {
    if (!client) return;
    const message = JSON.parse(event.nativeEvent.data) as {
      type: string;
      id: number;
      action: Command | { type: 'export'; name: string; data: string };
    };
    if (message.type === 'ready') {
      shown.current = sectionView(client.view(), section);
      emit({ type: 'init', section, jump, appearance, view: shown.current });
      setLoaded(true);
      return;
    }
    if (message.type === 'close') {
      close();
      return;
    }
    if (message.type !== 'command') return;
    try {
      const cmd = message.action;
      if (cmd.type === 'export') {
        const name = cmd.name.replace(/[\\/:*?"<>|\x00-\x1f]/g, '_');
        const uri = await saveDelivery({ name, base64: cmd.data });
        try {
          await exportDelivery(uri, name);
        } finally {
          await FileSystem.deleteAsync(uri, { idempotent: true });
        }
        emit({ type: 'result', id: message.id });
      } else {
        const value = await client.command(cmd);
        emit({ type: 'result', id: message.id, value });
      }
    } catch (reason) {
      emit({ type: 'result', id: message.id, error: reason instanceof Error ? reason.message : String(reason) });
    }
  }
  if (!client || supported === false || error)
    return (
      <View style={styles.empty}>
        <Text style={styles.label}>
          {error || (client ? '请更新 MiBo 主机后使用笔记和手账' : '请重新配对 MiBo 主机')}
        </Text>
        {!!error && (
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              setError('');
              setLoaded(false);
              setEpoch((n) => n + 1);
            }}
          >
            <Text style={styles.retry}>重试</Text>
          </Pressable>
        )}
      </View>
    );
  if (!source) return <ActivityIndicator style={styles.empty} />;
  return (
    <View style={styles.web}>
      {/* Android's emulated GPU can reuse stale SVG tiles after a resize.
          Keep hardware acceleration on physical phones. */}
      <WebView
        key={epoch}
        androidLayerType={!isDevice && section === 'journal' ? 'software' : 'none'}
        style={styles.web}
        ref={web}
        source={source}
        onMessage={(e) => void onMessage(e)}
        originWhitelist={['*']}
        onShouldStartLoadWithRequest={(r) => r.url === editorOrigin || r.url === 'about:blank'}
        onError={(e) => setError(e.nativeEvent.description)}
        onRenderProcessGone={() => setError('编辑器已退出，请重新打开')}
        onContentProcessDidTerminate={() => setError('编辑器已退出，请重新打开')}
        allowFileAccess={false}
        mixedContentMode="never"
        allowFileAccessFromFileURLs={false}
        allowUniversalAccessFromFileURLs={false}
        javaScriptCanOpenWindowsAutomatically={false}
        setSupportMultipleWindows={false}
        thirdPartyCookiesEnabled={false}
        sharedCookiesEnabled={false}
        domStorageEnabled={false}
        automaticallyAdjustContentInsets={false}
        hideKeyboardAccessoryView
        keyboardDisplayRequiresUserAction={false}
      />
      {!loaded && <ActivityIndicator pointerEvents="none" style={StyleSheet.absoluteFill} />}
    </View>
  );
}

const makeStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    menu: {
      position: 'absolute',
      right: 12,
      width: 196,
      padding: 8,
      flexDirection: 'row',
      gap: 4,
      backgroundColor: colors.card,
      elevation: 8,
      shadowColor: colors.textPrimary,
      shadowOpacity: 0.1,
      shadowRadius: 12,
      shadowOffset: { width: 0, height: 4 },
      borderRadius: radius.lg,
    },
    item: { flex: 1, minHeight: 76, gap: 8, alignItems: 'center', justifyContent: 'center', borderRadius: radius.lg },
    pressed: { backgroundColor: colors.surfaceHover },
    label: { fontSize: 14, color: colors.textPrimary },
    retry: { color: colors.accent, padding: 12 },
    web: { flex: 1, backgroundColor: colors.content },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  });
