import {
  createContext,
  useContext,
  useMemo,
  useEffect,
  useLayoutEffect,
  useState,
  useCallback,
  useRef,
  type ReactNode,
} from "react";
import {
  Modal,
  ActivityIndicator,
  ScrollView,
  Pressable,
  StyleSheet,
  View,
  KeyboardAvoidingView,
  Platform,
} from "react-native";
import { WebView, type WebViewProps } from "react-native-webview";
import { randomUUID } from "expo-crypto";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  X,
  Blocks,
  ListChecks,
  Calculator,
  Wallet,
  BookHeart,
  FolderOpen,
  NotebookPen,
  ChartColumn,
  Languages,
  Clock,
  FileText,
  Image,
  Wrench,
  CalendarDays,
  Star,
  ClipboardList,
  Video,
  Music,
  Pencil,
  Timer,
  Search,
  Globe,
  Heart,
  Cloud,
  Camera,
  Sparkles,
  SquareCheck,
} from "lucide-react-native";
import type { useMiBo } from "../mibo/useMiBo";
import { packageCache } from "../mibo/package-cache";
import { pluginDocument, relayMessage, relayReply } from "../mibo/package-frame";
import {
  availablePlacements,
  launchKey,
  invokePackage,
  loadPackagePage,
  launchAvailable,
  createGuestChannel,
  type PackageSlot,
  type LaunchContext,
  type PackageLaunch,
  type PackageDirectory,
  type PackageRpc,
  type PackageIcon,
} from "../mibo/mibo-package";
import { Text } from "../components/Typography";
import { Header, HeaderAction } from "../components/Header";
import { useTheme, useThemedStyles } from "../theme/theme-context";
import { space, radius, fontSize, type ThemeColors } from "../theme/tokens";

type Session = { scope: string; id: string; launch: PackageLaunch };
type Host = { directory?: PackageDirectory; active?: boolean; rpc?: PackageRpc; open?: (p: PackageLaunch) => void };
const Sharing = createContext<Host>({});
export const usePackages = () => useContext(Sharing);
const icons = {
  Blocks,
  ListChecks,
  Calculator,
  Wallet,
  BookHeart,
  FolderOpen,
  NotebookPen,
  ChartColumn,
  Languages,
  Clock,
  FileText,
  Image,
  Wrench,
  CalendarDays,
  Star,
  ClipboardList,
  Video,
  Music,
  Pencil,
  Timer,
  Search,
  Globe,
  Heart,
  Cloud,
  Camera,
  Sparkles,
  SquareCheck,
};
export function PackageIconView({ name, size = 20 }: { name: PackageIcon; size?: number }) {
  const Icon = Object.hasOwn(icons, name) ? icons[name] : Blocks;
  const { colors } = useTheme();
  return <Icon color={colors.accent} strokeWidth={1.7} size={size} />;
}

export function usePackageSlot(slot: PackageSlot, context?: LaunchContext) {
  const { directory, open } = usePackages();
  return availablePlacements(directory, slot).map((item) => ({
    key: launchKey(item),
    title: item.placement.title,
    icon: item.placement.icon,
    run: () => open?.({ ...item, context }),
  }));
}

export function MiBoPackageHost({ mibo, children }: { mibo: ReturnType<typeof useMiBo>; children: ReactNode }) {
  const { active: pair, phase, view, rpcForPairing } = mibo;
  const scope = pair && phase !== "revoked" ? JSON.stringify([pair.instanceId, pair.deviceId, pair.fingerprint]) : "";
  const [selection, set] = useState<Session>();
  const [saved, remember] = useState<{ scope: string; directory?: PackageDirectory }>();
  const connected = mibo.hasPluginView;
  const live = connected ? view?.pluginDirectory : undefined;
  const revision = live?.revision;
  useEffect(() => {
    if (!scope) return;
    const cache = packageCache(scope);
    let disposed = false;
    if (connected) {
      remember({ scope, directory: live });
      void cache.reconcile(live).catch(() => {});
    } else if (phase === "offline" || phase === "connecting") {
      void cache
        .directory()
        .then((directory) => {
          if (!disposed) remember({ scope, directory });
        })
        .catch(() => {});
    }
    return () => {
      disposed = true;
    };
  }, [scope, connected, revision, phase]);
  useEffect(() => {
    set(undefined);
  }, [scope]);
  const directory = connected ? live : saved?.scope === scope ? saved.directory : undefined;
  const rpc = useMemo<PackageRpc | undefined>(() => {
    if (!connected || !scope || !pair) return;
    return async <T,>(request: Parameters<PackageRpc>[0]) => {
      const job = rpcForPairing(pair, "plugin-runtime", [request], 180000);
      if (!job) throw Error("MiBo 配对已切换，请重新打开。");
      return (await job) as T;
    };
  }, [connected, scope, pair, rpcForPairing]);
  const open = useCallback(
    (launch: PackageLaunch) => {
      if (scope) set({ launch, scope, id: randomUUID() });
    },
    [scope],
  );
  const close = useCallback(() => set(undefined), []);
  const active = !!scope && selection?.scope === scope;
  const available = !!selection && launchAvailable(directory, selection.launch);
  const retained =
    !!selection?.launch.placement.view &&
    !!directory?.items.some((p) => p.enabled && p.installId === selection.launch.entry.installId);
  const context = useMemo(
    () => ({ directory, active, open, rpc }),
    [active, open, rpc, directory?.revision, !!directory],
  );
  return (
    <Sharing.Provider value={context}>
      {children}
      {active && selection && (
        <PackagePage
          key={selection.id}
          session={selection}
          close={close}
          rpc={available ? rpc : undefined}
          available={available}
          retained={retained}
        />
      )}
    </Sharing.Provider>
  );
}

function readable(e: unknown) {
  const msg = e instanceof Error ? e.message : String(e);
  return msg === "PLUGIN_OFFLINE"
    ? "请连接 MiBo 后使用此功能。"
    : msg === "PLUGIN_INTEGRITY"
      ? "页面校验失败，请重新打开插件。"
      : msg;
}

function PackagePage({
  session,
  rpc,
  close,
  available,
  retained,
}: {
  session: Session;
  rpc?: PackageRpc;
  close: () => void;
  available: boolean;
  retained: boolean;
}) {
  const { scope, id, launch } = session;
  const { placement } = launch;
  const { colors, effectiveMode } = useTheme(),
    dark = effectiveMode === "dark";
  const web = useRef<WebView<WebViewProps>>(null);
  const bridge = useRef<ReturnType<typeof createGuestChannel> | undefined>(undefined);
  const [nonce] = useState(() => randomUUID());
  const [error, fail] = useState("");
  const [html, set] = useState("");
  const [receipt, done] = useState<string>();
  const styles = useThemedStyles(sheet);
  const { top, bottom } = useSafeAreaInsets();
  const live = useRef(rpc);
  const compact = !placement.view || placement.view.dialog;
  const source = useMemo(
    () => (html ? { html: pluginDocument(html, nonce), baseUrl: "https://mibo-plugin.invalid/" } : undefined),
    [html, nonce],
  );
  const back = () => (bridge.current ? bridge.current.back() : close());
  useLayoutEffect(() => {
    live.current = rpc;
    bridge.current?.update(rpc, dark, "zh-CN");
  }, [rpc, dark]);
  useLayoutEffect(() => {
    if (!retained || !placement.view) return;
    const channel = createGuestChannel(launch, randomUUID, (r) => web.current?.injectJavaScript(relayReply(r)), close);
    channel.update(live.current, dark, "zh-CN");
    bridge.current = channel;
    return () => {
      channel.dispose();
      bridge.current = undefined;
    };
  }, [retained, placement, launch, close]);
  useEffect(() => {
    if (!available) return;
    let disposed = false;
    async function run() {
      if (disposed) return;
      if (placement.view) {
        const text = await loadPackagePage(scope, launch, packageCache(scope), live.current);
        if (!disposed) set(text);
      } else {
        const value = await invokePackage(live.current, launch, id, launch.context ?? {});
        if (!disposed) done(typeof value === "string" ? value : (JSON.stringify(value, null, 2) ?? "操作完成"));
      }
    }
    void Promise.resolve()
      .then(run)
      .catch((e) => {
        if (!disposed) fail(readable(e));
      });
    return () => {
      disposed = true;
    };
  }, [launch, scope, id, placement]);
  return (
    <Modal
      visible
      transparent={compact}
      animationType={compact ? "fade" : "slide"}
      onRequestClose={back}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView
        style={[styles.layer, compact && styles.overlay, { paddingTop: top, paddingBottom: bottom }]}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <View style={compact ? styles.dialog : styles.page}>
          <Header
            title={placement.title}
            onBack={back}
            right={
              <HeaderAction label="关闭插件" onPress={close}>
                <X color={colors.textPrimary} size={20} />
              </HeaderAction>
            }
          />
          {!available && <Text style={styles.error}>插件已更新或停用，请返回后重新打开。</Text>}
          {!available && !(retained && source) ? null : error ? (
            <ScrollView>
              <Text style={styles.error} selectable>
                {error}
              </Text>
            </ScrollView>
          ) : receipt !== undefined ? (
            <ScrollView>
              <Text style={styles.result} selectable>
                {receipt || "操作完成"}
              </Text>
            </ScrollView>
          ) : source ? (
            <WebView<WebViewProps>
              ref={web}
              source={source}
              style={styles.page}
              onMessage={(e) => void bridge.current?.receive(relayMessage(e.nativeEvent.data, nonce))}
              originWhitelist={["*"]}
              onShouldStartLoadWithRequest={(r) =>
                r.url === source.baseUrl || r.url === "about:blank" || r.url === "about:srcdoc"
              }
              onError={(e) => fail(e.nativeEvent.description)}
              onRenderProcessGone={() => fail("插件已退出，请重新打开。")}
              onContentProcessDidTerminate={() => fail("插件已退出，请重新打开。")}
              allowFileAccess={false}
              allowFileAccessFromFileURLs={false}
              allowUniversalAccessFromFileURLs={false}
              thirdPartyCookiesEnabled={false}
              sharedCookiesEnabled={false}
              mixedContentMode="never"
              javaScriptCanOpenWindowsAutomatically={false}
              setSupportMultipleWindows={false}
              domStorageEnabled={false}
              automaticallyAdjustContentInsets={false}
              geolocationEnabled={false}
              allowsInlineMediaPlayback={false}
            />
          ) : (
            <ActivityIndicator color={colors.accent} style={styles.page} />
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}
export function PackageButton({
  slot,
  context,
  compact,
  onSelect,
}: {
  slot: PackageSlot;
  context: LaunchContext;
  compact?: boolean;
  onSelect?: () => void;
}) {
  const items = usePackageSlot(slot, context);
  const [select, show] = useState(false);
  const { colors } = useTheme();
  const { bottom } = useSafeAreaInsets();
  const styles = useThemedStyles(sheet);
  if (!items.length) return null;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="插件操作"
        hitSlop={5}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
        onPress={() => show(true)}
      >
        <Blocks color={colors.textSecondary} size={16} strokeWidth={1.7} />
        {!compact && <Text style={styles.label}>插件</Text>}
      </Pressable>
      {select && (
        <Modal
          visible
          transparent
          onRequestClose={() => show(false)}
          animationType="fade"
          statusBarTranslucent
          navigationBarTranslucent
        >
          <View style={styles.overlay}>
            <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="关闭菜单" onPress={() => show(false)} />
            <ScrollView style={[styles.actions, { marginBottom: bottom }]} keyboardShouldPersistTaps="handled">
              {items.map((item) => (
                <Pressable
                  key={item.key}
                  accessibilityRole="button"
                  accessibilityLabel={item.title}
                  style={({ pressed }) => [styles.item, pressed && styles.pressed]}
                  onPress={() => {
                    show(false);
                    onSelect?.();
                    item.run();
                  }}
                >
                  <PackageIconView name={item.icon} />
                  <Text style={styles.label}>{item.title}</Text>
                </Pressable>
              ))}
            </ScrollView>
          </View>
        </Modal>
      )}
    </>
  );
}
const sheet = (c: ThemeColors) =>
  StyleSheet.create({
    layer: { flex: 1, backgroundColor: c.content },
    page: { flex: 1, backgroundColor: c.content },
    overlay: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.overlay,
      paddingHorizontal: space.s4,
    },
    dialog: {
      width: "100%",
      height: "65%",
      maxHeight: 500,
      maxWidth: 520,
      backgroundColor: c.content,
      borderRadius: radius.lg,
      overflow: "hidden",
    },
    error: { padding: space.s4, fontSize: fontSize.body, color: c.danger },
    result: { padding: space.s4, fontSize: fontSize.body, color: c.textPrimary },
    button: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      justifyContent: "center",
      gap: space.s2,
      padding: space.s2,
      borderRadius: radius.lg,
    },
    label: { fontSize: fontSize.body, color: c.textPrimary, flexShrink: 1 },
    pressed: { backgroundColor: c.surface },
    actions: {
      flexGrow: 0,
      maxHeight: "70%",
      width: "100%",
      maxWidth: 460,
      paddingVertical: space.s2,
      borderRadius: radius.lg,
      backgroundColor: c.content,
    },
    item: { flexDirection: "row", padding: space.s4, gap: space.s3, alignItems: "center" },
  });
