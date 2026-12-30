import { randomUUID } from "expo-crypto";
import * as DocumentPicker from 'expo-document-picker';
import { partSize } from '../mibo/paper/model';
import { Asset } from 'expo-asset';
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
import { emptyView, type Command, type PaperClient, type PaperView } from '../mibo/paper/client';
import type { RemoteClient } from '../connection/remote-client';
import type { ModelCapabilities } from '../protocol/types';
import type { Section } from '../mibo/paper/model';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { type ThemeColors } from '../theme/tokens';
import { withMobilePalette } from '../theme/paper';

const editorOrigin = 'https://mibo-paper.invalid/';
async function readEditor() {
  const local = await Asset.fromModule(require('../../assets/mibo-pages.html')).downloadAsync();
  if (!local.localUri) throw new Error('无法读取本机编辑器');
  return withMobilePalette(await FileSystem.readAsStringAsync(local.localUri));
}

export function MiBoPaperModal({ mibo, computer, section, close, onChat, jump }: {
  mibo: ReturnType<typeof useMiBo>;
  computer?: RemoteClient;
  section: Section | "schedule";
  close: () => void;
  onChat: (draft?: string) => void;
  jump?: { id: string; item: string };
}) {
  const back = useRef<(() => boolean) | null>(null);
  const insets = useSafeAreaInsets();
  const [editorReady, setEditorReady] = useState(false);
  const { colors, effectiveMode } = useTheme();
  const styled = editorReady;
  const dark = effectiveMode === 'dark';
  const goBack = () => { if (!back.current?.()) close(); };
  const feature = miBoFeatures.find(item => item.id === section);
  return (
    <Modal visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={goBack}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: colors.content }}>
        {styled && <StatusBar style={dark ? 'light' : 'dark'} />}
        <View style={{ flex: 1, paddingTop: styled ? 0 : insets.top, paddingBottom: styled ? 0 : insets.bottom }}>
          {!styled && <Header title={feature?.title ?? "定时任务"} onBack={goBack} />}
          <MiBoPaper key={[mibo.active?.instanceId, mibo.active?.deviceId, section].join(':')}
            section={section} computer={computer} onReady={setEditorReady} back={back} client={mibo.papers} jump={jump}
            supported={mibo.view ? mibo.view.paperVersion === 1 : undefined} close={close} onChat={onChat} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

type Props = {
  onReady: (ready: boolean) => void;
  onChat: (draft?: string) => void;
  client?: PaperClient;
  computer?: RemoteClient;
  section: Section | "schedule";
  supported?: boolean;
  close: () => void;
  back: RefObject<(() => boolean) | null>;
  jump?: { id: string; item: string };
};
function sectionView(view: PaperView, section: Section | "schedule") {
  const items = view.items.filter(
    (item) => section !== 'schedule' && section !== 'library' && section !== 'ledger' && (item.doc.kind === 'note' || item.doc.kind === 'folder') === (section === 'notes'),
  );
  const ids = new Set(items.map((i) => i.id));
  return { ...view, items, pending: view.pending.filter((req) => ids.has(req.page)) };
}
function MiBoPaper({ client, computer, section, supported, close, back, jump, onChat, onReady }: Props) {
  const { colors, effectiveMode } = useTheme();
  const styles = useThemedStyles(makeStyles);
  const web = useRef<WebView<WebViewProps>>(null);
  const [html, setHtml] = useState<string>();
  const [error, setError] = useState('');
  const [loaded, setLoaded] = useState(false);
  const insets = useSafeAreaInsets();
  useEffect(() => {
    onReady(Boolean(loaded && (section === "schedule" || (client && supported !== false)) && !error));
    return () => onReady(false);
  }, [loaded, client, supported, error, onReady, section]);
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
    void readEditor().then(body => { if (live) setHtml(body); })
      .catch((reason) => {
        if (live) setError(String(reason));
      });
    return () => {
      live = false;
    };
  }, [epoch]);
  useEffect(() => {
    if (!loaded || error) return;
    if (!client) {
      back.current = () => { emit({type:"back"});return true; };
      return () => { back.current = null; };
    }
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
    const message = JSON.parse(event.nativeEvent.data) as {
      type: string;
      id: number;
      value?: unknown;
      draft?: string;
      action: Command | {type:"computer-plans"} | { type: 'pick-files'; dir: string } | { type: 'export'; name: string; data: string };
    };
    if (message.type === 'ready') {
      shown.current = client ? sectionView(client.view(), section) : emptyView();
      emit({ type: 'init', section, jump, appearance, view: shown.current });
      setLoaded(true);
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
      if (cmd.type === 'computer-plans') {
        if (section !== 'schedule' || !computer) throw Error('请先连接项目电脑');
        // 旧桌面端会断开收到未知命令的连接。按当前配对电脑的能力读取。
        const capabilities = await computer.command<ModelCapabilities>('capability.models');
        if (!capabilities.features?.scheduleList) throw Error('请更新电脑端 EasyMint 后查看定时任务');
        const value = await computer.command('schedule.list');
        emit({ type:'result',id:message.id,value });
      } else if (!client) {
        throw Error('请先连接 MiBo 主机');
      } else if (cmd.type === 'pick-files') {
        if (section !== 'library') throw Error('仅支持在资料库选择文件');
        const result = await DocumentPicker.getDocumentAsync({type:'*/*', multiple:true, copyToCacheDirectory:true});
        if (!result.canceled) {
          try {
            for (const file of result.assets) {
              const info = await FileSystem.getInfoAsync(file.uri);
              if (!info.exists || info.isDirectory || !file.name || /[\\/]/.test(file.name)) throw Error('无法读取文件');
              const path = cmd.dir ? cmd.dir + '/' + file.name : file.name;
              const id = randomUUID();
              for (let offset = 0; offset < info.size || offset === 0; offset += partSize) {
                const data = info.size ? await FileSystem.readAsStringAsync(file.uri, {
                  encoding:FileSystem.EncodingType.Base64, position:offset, length:Math.min(partSize,info.size-offset),
                }) : '';
                await client.command({type:'remote',query:{action:'library',input:{method:'upload',path,id,offset,size:info.size,data}}});
              }
            }
          } finally {
            // Only direct picker cache children, including untouched files in a failed batch.
            const cache = FileSystem.cacheDirectory;
            if (cache) {
              const prefix = cache.replace(/\/?$/, "/") + "DocumentPicker/";
              for (const {uri} of result.assets) {
                if (!uri.startsWith(prefix) || !/^[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]*)?$/.test(uri.slice(prefix.length))) continue;
                await FileSystem.deleteAsync(uri, {idempotent:true}).catch(() => {});
              }
            }
          }
        }
        emit({type:'result',id:message.id});
      } else if (cmd.type === 'export') {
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
  if ((section !== "schedule" && (!client || supported === false)) || error)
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
