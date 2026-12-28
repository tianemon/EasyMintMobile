import { showDialog } from '../components/dialogs';
import { NeutralSwitch as Switch } from '../components/NeutralSwitch';
import { useCallback, useEffect, useRef, useState } from "react";
import * as FileSystem from "expo-file-system/legacy";
import { randomUUID } from "expo-crypto";
import { exportDelivery } from "../mibo/delivery";
import { usePackages, usePackageSlot } from "./MiBoPackageHost";
import { Search, Check, Blocks, Boxes, CircleHelp, X, RefreshCw } from "lucide-react-native";
import { Modal, View, ScrollView, Pressable, StyleSheet } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text, TextInput } from "../components/Typography";
import { Button } from "../components/Button";
import { ChevronIcon } from "../components/icons";
import { useTheme, useThemedStyles } from "../theme/theme-context";
import { fontSize, space, radius, type ThemeColors } from "../theme/tokens";
import type { PluginEdit, PluginSettings, PluginGroup, PluginTool } from "../mibo/plugins";

type Props = {
  features: (query: string, empty: boolean) => React.ReactNode;
  id: string;
  revision: number;
  rpc: <T>(id: string | undefined, method: string, args?: unknown[]) => Promise<T> | undefined;
};
type Page = { kind: "group"; id: string } | { kind: "tool" | "versions"; id: string; name: string };
export function MiBoPlugins({ onClose, ...props }: Props & { onClose?: () => void }) {
  const [open, set] = useState(false);
  const close = onClose ?? (() => set(false));
  const back = useRef<() => void>(close);
  const { colors } = useTheme(),
    s = useThemedStyles(styles);
  return (
    <>
      {!onClose && <Pressable accessibilityRole="button" style={s.entry} onPress={() => set(true)}>
        <Text style={s.label}>插件管理</Text>
        <ChevronIcon size={15} color={colors.textSecondary} />
      </Pressable>}
      {(onClose || open) && (
        <Modal
          visible
          animationType="slide"
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={() => back.current()}
        >
          <Panel key={props.id} {...props} back={back} close={close} />
        </Modal>
      )}
    </>
  );
}
function Panel({ features, rpc, id, revision, close, back }: Props & { close: () => void; back: { current: () => void } }) {
  const [data, set] = useState<PluginSettings>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [saved, done] = useState(false);
  const [query, filter] = useState(""),
    [show, toggle] = useState(false),
    [stack, navigate] = useState<Page[]>([]);
  const serial = useRef(0),
    sending = useRef(false);
  const rpcRef = useRef(rpc);
  rpcRef.current = rpc;
  const { rpc: runPlugin, directory } = usePackages();
  const entries = usePackageSlot("mibo.settings");
  const s = useThemedStyles(styles),
    insets = useSafeAreaInsets(),
    { colors } = useTheme();
  const load = useCallback(
    async (change?: PluginEdit, state?: PluginSettings) => {
      if (sending.current) return;
      const current = ++serial.current;
      if (change) {
        sending.current = true;
        wait(true);
      }
      fail("");
      done(false);
      try {
        const result = await rpcRef.current<PluginSettings>(id, "plugins", [
          {
            instanceId: id,
            ...(state
              ? {
                  generation: state.generation,
                  revision: state.revision,
                  ...(state.packageRevision === undefined ? {} : { packageRevision: state.packageRevision }),
                  change,
                }
              : {}),
          },
        ]);
        if (!result) throw Error("请连接主机或更新 MiBo 后再试。");
        if (current === serial.current) {
          set(result);
          done(!!change);
        }
      } catch (e) {
        if (current === serial.current) fail(e instanceof Error ? e.message : "未能读取插件");
      } finally {
        sending.current = false;
        if (current === serial.current) wait(false);
      }
    },
    [id],
  );
  useEffect(() => {
    void load();
  }, [load, revision, directory?.revision]);
  useEffect(
    () => () => {
      ++serial.current;
    },
    [],
  );
  const edit = (c: PluginEdit) => void load(c, data);
  const manage = async <T,>(request: Record<string, unknown>, finish?: (x: T) => void | Promise<void>) => {
    if (!runPlugin || sending.current) return;
    const tick = ++serial.current;
    sending.current = true;
    wait(true);
    fail("");
    done(false);
    try {
      const result = await runPlugin<T>({ action: "admin", request });
      if (tick === serial.current) {
        if (finish) await finish(result);
        else {
          sending.current = false;
          if (request.action === "remove") navigate([]);
          await load();
          done(true);
        }
      }
    } catch (e) {
      if (tick === serial.current) fail(e instanceof Error ? e.message : String(e));
    } finally {
      sending.current = false;
      wait(false);
    }
  };
  const save = async (bundle: unknown) => {
    if (!FileSystem.cacheDirectory) throw Error("手机存储不可用。");
    const name = (group?.id ?? "plugin").replace(/[^a-z0-9_-]/gi, "_") + ".mibo.json";
    const path = FileSystem.cacheDirectory + randomUUID() + "-" + name;
    try {
      await FileSystem.writeAsStringAsync(path, JSON.stringify(bundle, null, 2));
      await exportDelivery(path, name);
    } finally {
      await FileSystem.deleteAsync(path, { idempotent: true }).catch(() => {});
    }
  };
  const q = query.trim().toLowerCase();
  const page = stack.at(-1);
  const go = (next: Page) => {
    fail("");
    done(false);
    navigate([...stack, next]);
  };
  const pop = () => {
    fail("");
    done(false);
    if (stack.length) navigate(stack.slice(0, -1));
    else close();
  };
  back.current = pop;
  const group = page && "id" in page ? data?.groups.find((g) => g.id === page.id) : undefined;
  const tool = page && "name" in page ? group?.tools.find((t) => t.name === page.name) : undefined;
  const builtin = group?.source === "builtin";
  const title = !page
    ? "插件管理"
    : page.kind === "versions"
      ? "版本记录"
      : page.kind === "tool"
        ? "工具详情"
        : (group?.title ?? "插件详情");
  const groups = data?.groups.filter((g) => g.source !== "builtin" || (show && g.tools.length > 0)) ?? [];
  const mine = groups.filter((g) => g.source === "package" || g.source === "extension");
  const local = groups.find((g) => g.source === "local");
  const groupTitle = (g: PluginGroup) => g.source === "local" ? "独立工具" : g.title;
  const openTool = (g: PluginGroup, t: PluginTool) => go({ kind: "tool", id: g.id, name: t.name });
  const sw = (name: string, value: boolean, change: (v: boolean) => void, disabled = false) => (
    <Switch accessibilityLabel={name} disabled={busy || disabled} value={value} onValueChange={change} />
  );
  const row = (name: string, onPress: () => void, value?: string) => (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [s.row, pressed && s.pressed]}>
      <Text style={s.label}>{name}</Text>
      {!!value && <Text style={s.secondary}>{value}</Text>}
      <ChevronIcon color={colors.textSecondary} size={15} />
    </Pressable>
  );
  const toggleRow = (name: string, value: boolean, change: (v: boolean) => void, disabled = false) => (
    <View style={s.row}>
      <Text style={s.label}>{name}</Text>
      {sw(name, value, change, disabled)}
    </View>
  );
  const toolRow = (g: PluginGroup, t: PluginTool) => (
    <View style={s.row} key={g.id + "-" + t.name}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t.title}
        onPress={() => openTool(g, t)}
        style={({ pressed }) => [s.body, pressed && s.pressed]}
      >
        <Text style={s.name}>{t.title}</Text>
        <Text numberOfLines={1} style={s.secondary}>
          {q && !page ? groupTitle(g) + " · " : ""}
          {t.enabled && g.enabled && t.effective === "hidden" ? "暂不可用" : t.description}
        </Text>
      </Pressable>
      {g.source !== "builtin" &&
        sw(t.title, t.enabled, (enabled) => edit({ scope: "tool", plugin: g.id, name: t.name, enabled }), !g.enabled)}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t.title + "详情"}
        onPress={() => openTool(g, t)}
        style={s.arrow}
      >
        <ChevronIcon color={colors.textSecondary} size={15} />
      </Pressable>
    </View>
  );
  const matchingGroups = q
    ? groups.filter((g) => g.source !== "local" && [g.title, g.id].some((t) => t.toLowerCase().includes(q)))
    : [];
  const matches = q
    ? groups.flatMap((g) =>
        g.tools
          .filter((t) => [groupTitle(g), t.title, t.name, t.description].some((v) => v.toLowerCase().includes(q)))
          .map((t) => toolRow(g, t)),
      )
    : [];
  const groupCard = (g: PluginGroup) => {
    const Icon = g.pack || g.source === "extension" ? Blocks : Boxes;
    return (
      <View key={g.id} style={s.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={g.title}
          onPress={() => go({ kind: "group", id: g.id })}
          style={({ pressed }) => [s.launch, pressed && s.pressed]}
        >
          <View style={s.glyph}>
            <Icon size={20} color={colors.accent} />
          </View>
          <View style={s.body}>
            <Text style={s.name}>{g.title}</Text>
            <Text style={s.secondary}>
              {g.pack
                ? g.pack.version + (g.source === "builtin" ? " · 只读" : g.enabled ? "" : " · 已停用")
                : g.source === "builtin"
                  ? g.tools.length + " 个工具 · 只读"
                  : !g.available
                    ? "当前不可用"
                    : !g.enabled
                      ? "已停用"
                      : g.tools.length
                        ? g.tools.filter((t) => t.enabled).length + " / " + g.tools.length + " 已启用"
                        : "还没有工具"}
            </Text>
          </View>
        </Pressable>
        {g.source !== "builtin" &&
          sw(g.title, g.enabled, (enabled) => edit({ scope: "plugin", plugin: g.id, enabled }))}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={g.title + "详情"}
          onPress={() => go({ kind: "group", id: g.id })}
          style={s.arrow}
        >
          <ChevronIcon color={colors.textSecondary} size={15} />
        </Pressable>
      </View>
    );
  };
  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.entry}>
        <Pressable accessibilityLabel="返回" accessibilityRole="button" hitSlop={5} style={s.icon} onPress={pop}>
          <ChevronIcon direction="left" size={20} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.heading}>{title}</Text>
        <Pressable
          accessibilityRole="button"
          style={s.icon}
          hitSlop={5}
          accessibilityLabel="刷新"
          disabled={busy}
          onPress={() => void load()}
        >
          <RefreshCw size={18} color={colors.textSecondary} />
        </Pressable>
      </View>
      <ScrollView
        key={stack.length}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.list, { paddingBottom: insets.bottom + space.s6 }]}
      >
        {!!error && (
          <View style={s.row}>
            <Text style={s.error}>{error}</Text>
            <Button secondary compact label="刷新" onPress={() => void load()} />
          </View>
        )}
        {!data && !!error && features("", false)}
        {!data && !error && <Text style={s.footer}>正在读取插件…</Text>}
        {data &&
          (!page ? (
            <>
              <View style={s.search}>
                <Search size={17} color={colors.textSecondary} />
                <TextInput
                  style={s.input}
                  placeholder="搜索插件、工具或功能"
                  accessibilityLabel="搜索插件、工具或功能"
                  placeholderTextColor={colors.textSecondary}
                  value={query}
                  onChangeText={filter}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {!!query && (
                  <Pressable
                    accessibilityLabel="清除搜索"
                    accessibilityRole="button"
                    onPress={() => filter("")}
                    hitSlop={10}
                  >
                    <X size={16} color={colors.textSecondary} />
                  </Pressable>
                )}
              </View>
              {q ? (
                <>
                  <Text style={s.section}>搜索结果</Text>
                  {matches.length || matchingGroups.length ? (
                    <View style={s.card}>{matchingGroups.map(groupCard)}{matches}</View>
                  ) : null}
                </>
              ) : (
                <>
                  <Text style={s.section}>我的插件</Text>
                  {mine.length ? <View style={s.card}>{mine.map(groupCard)}</View> : (
                    <Text style={s.footer}>可以让 MiBo 制作插件，或把插件包发给 MiBo 安装。</Text>
                  )}
                  {!!entries.length && (
                    <View style={s.card}>
                      {entries.map((e) => <View key={e.key}>{row(e.title, e.run)}</View>)}
                    </View>
                  )}
                  {!!local?.tools.length && (
                    <>
                      <View style={s.sectionRow}>
                        <Text style={s.section}>独立工具</Text>
                        <Pressable accessibilityRole="button" accessibilityLabel="什么是独立工具" hitSlop={8}
                          style={({pressed}) => [s.help, pressed && s.pressed]}
                          onPress={() => showDialog("独立工具", "独立工具是单独注册、可在聊天中调用的能力，例如批量重命名。你让 MiBo 做的功能如果打包成插件，会列在「我的插件」里。")}>
                          <CircleHelp size={16} color={colors.textSecondary} />
                        </Pressable>
                      </View>
                      <View style={s.card}>
                        {!local.enabled && toggleRow("启用独立工具", false, enabled => edit({scope:"plugin", plugin:local.id, enabled}))}
                        {local.tools.map(t => toolRow(local, t))}
                      </View>
                    </>
                  )}
                </>
              )}
              {features(q, !!q && !matches.length && !matchingGroups.length)}
              <View style={[s.card, { marginTop: space.s6 }]}>
                {toggleRow("显示内置工具", show, toggle)}
                {!q && groups.filter((g) => g.source === "builtin").map(groupCard)}
              </View>
            </>
          ) : page.kind === "group" && group ? (
            <>
              {!builtin && (
                <View style={s.card}>
                  {toggleRow("启用插件", group.enabled, (enabled) =>
                    edit({ scope: "plugin", plugin: group.id, enabled }),
                  )}
                </View>
              )}
              {!!group.tools.length && (
                <Text style={s.section}>
                  {builtin ? "只读工具" : "工具"} · {group.tools.length}
                </Text>
              )}
              {!!group.tools.length && <View style={s.card}>{group.tools.map((t) => toolRow(group, t))}</View>}
              {group.pack && !builtin && runPlugin && (
                <>
                  <Text style={s.section}>版本 {group.pack.version}</Text>
                  <View style={s.card}>
                    {row("导出插件", () => void manage({ action: "export", id: group.id }, save))}
                    {group.pack.versions
                      .filter((v) => v.digest !== group.pack?.versions[0]?.digest)
                      .map((v) => (
                        <View key={v.revision}>
                          {row("恢复版本 " + v.version, () =>
                            showDialog("恢复版本 " + v.version + "？", "现有插件数据会保留。", [
                              { text: "取消", style: "cancel" },
                              {
                                text: "恢复",
                                onPress: () =>
                                  void manage({
                                    action: "rollback",
                                    id: group.id,
                                    revision: group.pack!.revision,
                                    version: v.revision,
                                  }),
                              },
                            ]),
                          )}
                        </View>
                      ))}
                    {row("卸载插件", () =>
                      showDialog("卸载「" + group.title + "」？", "将移除插件和所有版本，独立数据仍会保留。", [
                        { text: "取消", style: "cancel" },
                        {
                          text: "卸载",
                          style: "destructive",
                          onPress: () =>
                            void manage({ action: "remove", id: group.id, revision: group.pack!.revision }),
                        },
                      ]),
                    )}
                  </View>
                </>
              )}
              {!group.tools.length && !group.pack && <Text style={s.footer}>还没有工具</Text>}
            </>
          ) : group && tool ? (
            <>
              {page.kind === "versions" ? (
                <>
                  <Text style={s.footer}>当前版本 {tool.revision}，恢复历史定义会生成新版本。</Text>
                  <View style={s.card}>
                    {tool.versions?.map((v) =>
                      v === tool.revision ? (
                        <View style={s.row} key={v}>
                          <Text style={s.label}>版本 {v}</Text>
                          <Check size={18} color={colors.accent} />
                        </View>
                      ) : (
                        <View key={v}>
                          {row(
                            "版本 " + v,
                            () =>
                              showDialog("恢复版本 " + v + "？", tool.title, [
                                { text: "取消", style: "cancel" },
                                {
                                  text: "恢复",
                                  onPress: () =>
                                    edit({ scope: "rollback", name: tool.name, revision: tool.revision!, version: v }),
                                },
                              ]),
                            "恢复",
                          )}
                        </View>
                      ),
                    )}
                  </View>
                </>
              ) : (
                <>
                  <Text style={s.toolTitle}>{tool.title}</Text>
                  <Text style={s.description}>{tool.description}</Text>
                  <View style={s.card}>
                    {!builtin &&
                      toggleRow(
                        "启用工具",
                        tool.enabled,
                        (enabled) => edit({ scope: "tool", plugin: group.id, name: tool.name, enabled }),
                        !group.enabled,
                      )}
                    {builtin && <Text style={s.footer}>内置工具 · 只读</Text>}
                    {tool.enabled && group.enabled && tool.effective === "hidden" && (
                      <Text style={s.footer}>暂不可用，请在桌面端检查插件设置。</Text>
                    )}
                    {!!tool.revision &&
                      row(
                        "版本记录",
                        () => go({ kind: "versions", id: group.id, name: tool.name }),
                        "版本 " + tool.revision,
                      )}
                  </View>
                  {group.source === "local" && !!tool.revision && (
                    <Pressable
                      disabled={busy}
                      accessibilityRole="button"
                      style={s.delete}
                      onPress={() =>
                        showDialog("删除工具及全部版本？", tool.title, [
                          { text: "取消", style: "cancel" },
                          {
                            text: "删除",
                            style: "destructive",
                            onPress: () => {
                              edit({ scope: "remove", name: tool.name, revision: tool.revision! });
                              pop();
                            },
                          },
                        ])
                      }
                    >
                      <Text style={{ color: colors.danger }}>删除工具</Text>
                    </Pressable>
                  )}
                </>
              )}
            </>
          ) : (
            <Text style={s.footer}>工具已变更，请返回刷新。</Text>
          ))}
        {(busy || saved) && (
          <Text accessibilityLiveRegion="polite" style={s.footer}>
            {busy ? "正在保存…" : "已保存到主机。"}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}
const styles = (c: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.content },
    entry: { paddingHorizontal: space.s4, minHeight: 54, flexDirection: "row", alignItems: "center", gap: space.s3 },
    heading: { fontSize: fontSize.lg, textAlign: "center", color: c.textPrimary, fontWeight: "600", flex: 1 },
    icon: { height: 38, width: 38, borderRadius: radius.full, backgroundColor: c.navigationSurface, justifyContent: "center", alignItems: "center" },
    list: { padding: space.s4 },
    card: { paddingHorizontal: space.s3, backgroundColor: c.card, borderRadius: radius.lg },
    row: { flexDirection: "row", alignItems: "center", minHeight: 54, gap: space.s2 },
    launch: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.s3 },
    arrow: { minWidth: 28, minHeight: 48, alignItems: "center", justifyContent: "center" },
    body: { flex: 1, paddingVertical: space.s3, gap: 3 },
    pressed: { opacity: 0.62 },
    glyph: {
      width: 36,
      height: 36,
      alignItems: "center",
      justifyContent: "center",
      backgroundColor: c.successSoft,
      borderRadius: radius.lg,
    },
    sectionRow: { flexDirection: "row", alignItems: "center", gap: space.s2 },
    help: { marginTop: space.s6, marginBottom: space.s2 },
    section: {
      fontSize: fontSize.sm,
      fontWeight: "600",
      color: c.textSecondary,
      paddingLeft: space.s3,
      marginTop: space.s6,
      marginBottom: space.s2,
    },
    name: { color: c.textPrimary, fontSize: fontSize.base, fontWeight: "500" },
    label: { flex: 1, fontSize: fontSize.base, color: c.textPrimary },
    secondary: { color: c.textSecondary, fontSize: fontSize.sm, flexShrink: 1 },
    footer: {
      color: c.textSecondary,
      fontSize: fontSize.sm,
      lineHeight: 21,
      paddingHorizontal: space.s3,
      marginTop: space.s2,
    },
    description: {
      color: c.textSecondary,
      fontSize: fontSize.base,
      lineHeight: 22,
      margin: space.s3,
      marginBottom: space.s6,
    },
    toolTitle: { fontSize: fontSize.xl, color: c.textPrimary, fontWeight: "600", marginHorizontal: space.s3 },
    error: { color: c.danger, fontSize: fontSize.sm, flex: 1 },
    search: {
      paddingHorizontal: space.s3,
      backgroundColor: c.card,
      borderRadius: radius.lg,
      flexDirection: "row",
      alignItems: "center",
      gap: space.s2,
    },
    input: { flex: 1, color: c.textPrimary, fontSize: fontSize.base, minHeight: 46 },
    delete: {
      backgroundColor: c.card,
      borderRadius: radius.lg,
      minHeight: 50,
      alignItems: "center",
      justifyContent: "center",
      marginTop: space.s6,
    },
  });
