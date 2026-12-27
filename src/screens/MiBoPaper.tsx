import { Asset } from 'expo-asset';
import * as SecureStore from 'expo-secure-store';
import { paperAppearanceKey, readPaperAppearance, type PaperAppearance } from '../mibo/paper/appearance';
import { isDevice } from 'expo-device';
import { StatusBar } from 'expo-status-bar';
import * as FileSystem from 'expo-file-system/legacy';
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Pressable, StyleSheet, View } from 'react-native';
import { WebView, type WebViewProps, type WebViewMessageEvent } from 'react-native-webview';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { miBoFeatures } from '../mibo/mibo-features';
import type { useMiBo } from '../mibo/useMiBo';
import { Header } from '../components/Header';
import { Text } from '../components/Typography';
import { exportDelivery, saveDelivery } from '../mibo/delivery';
import type { Command, PaperClient, PaperView } from '../mibo/paper/client';
import type { Section } from '../mibo/paper/model';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { type ThemeColors } from '../theme/tokens';
import { withMobilePalette } from '../theme/paper';

const editorOrigin = 'https://mibo-paper.invalid/';
// All three surfaces use the same device preference. Keep writes ordered
// even when leaving one WebView and immediately opening another.
let lastPreference: PaperAppearance | undefined;
let savePreference = Promise.resolve();
function remember(value: PaperAppearance) {
  lastPreference = value;
  savePreference = savePreference.then(() =>
    SecureStore.setItemAsync(paperAppearanceKey, JSON.stringify(value), {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    }),
  ).catch(() => {});
}
async function readEditor() {
  const local = await Asset.fromModule(require('../../assets/mibo-pages.html')).downloadAsync();
  if (!local.localUri) throw new Error('无法读取本机编辑器');
  return withMobilePalette(await FileSystem.readAsStringAsync(local.localUri));
}

export function MiBoPaperModal({ mibo, section, close, onChat, jump }: {
  mibo: ReturnType<typeof useMiBo>;
  section: Section;
  close: () => void;
  onChat: (draft?: string) => void;
  jump?: { id: string; item: string };
}) {
  const back = useRef<(() => boolean) | null>(null);
  const insets = useSafeAreaInsets();
  const [editorReady, setEditorReady] = useState(false);
  const [mode, setMode] = useState<PaperAppearance['mode']>('auto');
  const { colors, effectiveMode } = useTheme();
  const styled = editorReady && section !== 'library';
  const dark = mode === 'auto' ? effectiveMode === 'dark' : mode === 'dark';
  const goBack = () => { if (!back.current?.()) close(); };
  const feature = miBoFeatures.find(item => item.id === section)!;
  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={goBack}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.content }}>
        {styled && <StatusBar style={dark ? 'light' : 'dark'} />}
        <View style={{ flex: 1, paddingTop: styled ? 0 : insets.top, paddingBottom: styled ? 0 : insets.bottom }}>
          {!styled && <Header title={feature.title} onBack={goBack} />}
          <MiBoPaper key={[mibo.active?.instanceId, mibo.active?.deviceId, section].join(':')}
            section={section} onReady={setEditorReady} onMode={setMode} back={back} client={mibo.papers} jump={jump}
            supported={mibo.view ? mibo.view.paperVersion === 1 : undefined} close={close} onChat={onChat} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type Props = {
  onReady: (ready: boolean) => void;
  onMode: (mode: PaperAppearance['mode']) => void;
  onChat: (draft?: string) => void;
  client?: PaperClient;
  section: Section;
  supported?: boolean;
  close: () => void;
  back: RefObject<(() => boolean) | null>;
  jump?: { id: string; item: string };
};
function sectionView(view: PaperView, section: Section) {
  const items = view.items.filter(
    (item) => section !== 'library' && section !== 'ledger' && (item.doc.kind === 'note' || item.doc.kind === 'folder') === (section === 'notes'),
  );
  const ids = new Set(items.map((i) => i.id));
  return { ...view, items, pending: view.pending.filter((req) => ids.has(req.page)) };
}
function MiBoPaper({ client, section, supported, close, back, jump, onChat, onReady, onMode }: Props) {
  const { colors, effectiveMode } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const web = useRef<WebView<WebViewProps>>(null);
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const preference = useRef<PaperAppearance>(readPaperAppearance(undefined));
  const insets = useSafeAreaInsets();
  useEffect(() => {
    onReady(Boolean(loaded && client && supported !== false && !error));
    return () => onReady(false);
  }, [loaded, client, supported, error, onReady]);
  const shown = useRef<PaperView | undefined>(undefined);
  const [epoch, setEpoch] = useState(0);
  const appearance = useMemo(
    () => ({
      dark: effectiveMode === 'dark',
      insets,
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
    [colors, effectiveMode, insets],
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
    void Promise.all([readEditor(), SecureStore.getItemAsync(paperAppearanceKey).catch(() => null)])
      .then(([body, stored]) => {
        if (live) {
          preference.current = lastPreference ?? readPaperAppearance(stored);
          onMode(preference.current.mode);
          setHtml(body);
        }
      })
      .catch((reason) => {
        if (live) setError(String(reason));
      });
    return () => {
      live = false;
    };
  }, [epoch, onMode]);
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
          prior.draft !== item.draft ||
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
      value?: unknown;
      draft?: string;
      action: Command | { type: 'export'; name: string; data: string };
    };
    if (message.type === 'ready') {
      shown.current = sectionView(client.view(), section);
      emit({ type: 'init', section, jump, appearance, preference: preference.current, view: shown.current });
      setLoaded(true);
      return;
    }
    if (message.type === 'preference') {
      const next = readPaperAppearance(message.value);
      preference.current = next;
      onMode(next.mode);
      remember(next);
      return;
    }
    if (message.type === 'chat') { onChat(typeof message.draft === 'string' ? message.draft : undefined); return; }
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
  if (!source) return <ActivityIndicator color={colors.textSecondary} style={styles.empty} />;
  return (
    <View style={styles.web}>
      {/* Android's emulated GPU can reuse stale SVG tiles after a resize.
          Keep hardware acceleration on physical phones. */}
      <WebView<WebViewProps>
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
      {!loaded && <ActivityIndicator color={colors.textSecondary} pointerEvents="none" style={StyleSheet.absoluteFill} />}
    </View>
  );
}

const makeStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    label: { fontSize: 14, color: colors.textPrimary },
    retry: { color: colors.accent, padding: 12 },
    web: { flex: 1, backgroundColor: colors.content },
    empty: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 20 },
  });
