import { useCallback, useEffect, useRef, useState } from "react";
import { Search, Settings2, Check, Blocks, Boxes, Wrench, X, RefreshCw } from "lucide-react-native";
import { Modal, View, ScrollView, Pressable, Switch, StyleSheet, Alert } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text, TextInput } from "../components/Typography";
import { Button } from "../components/Button";
import { ChevronIcon } from "../components/icons";
import { useTheme, useThemedStyles } from "../theme/theme-context";
import { fontSize, space, radius, type ThemeColors } from "../theme/tokens";
import type { ModeChoice, PluginEdit, PluginSettings, PluginGroup, PluginTool } from "../mibo/plugins";

type Props = {
  id: string;
  revision: number;
  rpc: <T>(id: string | undefined, method: string, args?: unknown[]) => Promise<T> | undefined;
};
const names = {
  inherit: "继承上级",
  direct: "直接加载",
  "model-only": "仅模型直调",
  deferred: "按需搜索",
  codemode: "代码模式",
  hidden: "已停用",
};
const modes: ModeChoice[] = ["direct", "model-only", "deferred", "codemode"];
const hints: Record<ModeChoice, string> = {
  inherit: "自动跟随上一级的设置",
  direct: "每次请求都提供完整工具定义",
  "model-only": "允许模型直接调用，不允许脚本调用",
  deferred: "搜索匹配后加入当前会话",
  codemode: "通过脚本组合使用，减少中间结果占用",
};
type Page =
  | { kind: "settings" }
  | { kind: "group"; id: string }
  | { kind: "tool"; id: string; name: string }
  | { kind: "mode"; id?: string; name?: string }
  | { kind: "params" | "versions"; id: string; name: string };
export function MiBoPlugins({ rpc, id, revision }: Props) {
  const [open, set] = useState(false);
  const back = useRef<() => void>(() => set(false));
  const { colors } = useTheme(),
    s = useThemedStyles(styles);
  return (
    <>
      <Pressable accessibilityRole="button" style={s.entry} onPress={() => set(true)}>
        <Text style={s.label}>插件</Text>
        <ChevronIcon size={15} color={colors.textSecondary} />
      </Pressable>
      {open && (
        <Modal
          visible
          animationType="slide"
          statusBarTranslucent
          navigationBarTranslucent
          onRequestClose={() => back.current()}
        >
          <Panel key={id} rpc={rpc} id={id} revision={revision} back={back} close={() => set(false)} />
        </Modal>
      )}
    </>
  );
}
function Panel({ rpc, id, revision, close, back }: Props & { close: () => void; back: { current: () => void } }) {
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
          { instanceId: id, ...(state ? { generation: state.generation, revision: state.revision, change } : {}) },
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
  }, [load, revision]);
  useEffect(
    () => () => {
      ++serial.current;
    },
    [],
  );
  const edit = (c: PluginEdit) => void load(c, data);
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
  const groupMode = group?.mode && group.mode !== "inherit" ? group.mode : (data?.defaultMode ?? "direct");
  const title = !page
    ? "插件"
    : page.kind === "settings"
      ? "加载设置"
      : page.kind === "mode"
        ? "调用方式"
        : page.kind === "params"
          ? "参数和定义"
          : page.kind === "versions"
            ? "版本记录"
            : page.kind === "tool"
              ? "工具详情"
              : (group?.title ?? "插件详情");
  const groups = data?.groups.filter((g) => g.source !== "builtin" || show) ?? [];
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
          {q && !page ? g.title + " · " : ""}
          {t.effective === "hidden" && t.enabled && g.enabled ? "入口已关闭" : names[t.effective]}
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
  const matches = q
    ? groups.flatMap((g) =>
        g.tools
          .filter((t) => [g.title, t.title, t.name, t.description].some((v) => v.toLowerCase().includes(q)))
          .map((t) => toolRow(g, t)),
      )
    : [];
  const groupCard = (g: PluginGroup) => {
    const Icon = g.source === "local" ? Wrench : g.source === "extension" ? Blocks : Boxes;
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
              {g.source === "builtin"
                ? g.tools.length + " 个工具 · 只读"
                : !g.available
                  ? "当前不可用"
                  : !g.enabled
                    ? "已停用"
                    : g.tools.length
                      ? g.tools.filter((t) => t.effective !== "hidden").length + " / " + g.tools.length + " 已启用"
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
  const picker = () => {
    const parent = tool ? groupMode : data!.defaultMode;
    const current = tool?.mode ?? group?.mode ?? data!.defaultMode;
    const options = group ? ["inherit" as const, ...modes] : modes;
    return (
      <>
        <Text style={s.section}>{tool?.title ?? group?.title ?? "全局默认"}</Text>
        <View style={s.card}>
          {options.map((v) => (
            <Pressable
              key={v}
              accessibilityRole="radio"
              accessibilityState={{ checked: v === current, disabled: busy }}
              disabled={busy}
              style={({ pressed }) => [s.row, pressed && s.pressed]}
              onPress={() => {
                if (v !== current) {
                  if (group) edit({ scope: tool ? "tool" : "plugin", plugin: group.id, name: tool?.name, mode: v });
                  else if (v !== "inherit") edit({ scope: "settings", defaultMode: v });
                }
                pop();
              }}
            >
              <View style={s.body}>
                <Text style={s.name}>{v === "inherit" ? "继承 · " + names[parent] : names[v]}</Text>
                <Text style={s.secondary}>{hints[v]}</Text>
              </View>
              {current === v && <Check color={colors.accent} size={19} />}
            </Pressable>
          ))}
        </View>
        <Text style={s.footer}>选择按需搜索或代码模式会自动打开相应入口。代码模式允许脚本组合调用兼容工具。</Text>
      </>
    );
  };
  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.entry}>
        <Pressable accessibilityLabel="返回" accessibilityRole="button" style={s.icon} onPress={pop}>
          <ChevronIcon direction="left" size={20} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.heading}>{title}</Text>
        <Pressable
          accessibilityRole="button"
          style={s.icon}
          accessibilityLabel={page ? "刷新" : "加载设置"}
          disabled={busy}
          onPress={() => (page ? void load() : go({ kind: "settings" }))}
        >
          {page ? (
            <RefreshCw size={18} color={colors.textSecondary} />
          ) : (
            <Settings2 size={21} color={colors.textPrimary} />
          )}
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
        {!data && !error && <Text style={s.footer}>正在读取插件…</Text>}
        {data &&
          (!page ? (
            <>
              <View style={s.search}>
                <Search size={17} color={colors.textSecondary} />
                <TextInput
                  style={s.input}
                  placeholder="搜索插件或工具"
                  accessibilityLabel="搜索插件或工具"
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
              <Text style={s.section}>{q ? "搜索结果" : "我的插件"}</Text>
              {q ? (
                matches.length ? (
                  <View style={s.card}>{matches}</View>
                ) : (
                  <Text style={s.footer}>未找到匹配的工具</Text>
                )
              ) : (
                <>
                  <View style={s.card}>{groups.filter((g) => g.source !== "builtin").map(groupCard)}</View>
                  {!groups.some((g) => g.source !== "builtin" && g.tools.length > 0) && (
                    <Text style={s.footer}>可以请 MiBo 制作一个工具，例如把名单按行去重。注册后会出现在这里。</Text>
                  )}
                </>
              )}
              <Text style={s.section}>显示</Text>
              <View style={s.card}>
                {toggleRow("显示内置工具", show, toggle)}
                {!q && groups.filter((g) => g.source === "builtin").map(groupCard)}
              </View>
            </>
          ) : page.kind === "settings" ? (
            <>
              <View style={s.card}>{row("默认调用方式", () => go({ kind: "mode" }), names[data.defaultMode])}</View>
              <Text style={s.footer}>只影响选择了继承的自建工具和外接插件。</Text>
              <Text style={s.section}>工具入口</Text>
              <View style={s.card}>
                {toggleRow("工具搜索", data.search, (search) => edit({ scope: "settings", search }))}
                {toggleRow("代码模式", data.code, (code) => edit({ scope: "settings", code }))}
              </View>
              <Text style={s.footer}>
                工具搜索会按需加载匹配项。代码模式允许脚本调用兼容工具，包括延迟工具。关闭入口会暂停依赖它的工具，保留原配置。
              </Text>
            </>
          ) : page.kind === "mode" && (!page.id || group) && (!page.name || tool) ? (
            picker()
          ) : page.kind === "group" && group ? (
            <>
              {!builtin && (
                <View style={s.card}>
                  {toggleRow("启用插件", group.enabled, (enabled) =>
                    edit({ scope: "plugin", plugin: group.id, enabled }),
                  )}
                  {row(
                    "默认调用方式",
                    () => go({ kind: "mode", id: group.id }),
                    group.mode === "inherit" ? "继承 · " + names[groupMode] : names[groupMode],
                  )}
                </View>
              )}
              <Text style={s.section}>
                {builtin ? "只读工具" : "工具"} · {group.tools.length}
              </Text>
              <View style={s.card}>{group.tools.map((t) => toolRow(group, t))}</View>
              {!group.tools.length && <Text style={s.footer}>还没有工具</Text>}
            </>
          ) : group && tool ? (
            <>
              {page.kind === "params" ? (
                <View style={s.card}>
                  <Text selectable style={s.code}>
                    {JSON.stringify(tool.parameters, null, 2)}
                  </Text>
                </View>
              ) : page.kind === "versions" ? (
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
                              Alert.alert("恢复版本 " + v + "？", tool.title, [
                                { text: "取消" },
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
                  {tool.title !== tool.name && (
                    <Text selectable style={s.footer}>
                      {tool.name}
                    </Text>
                  )}
                  <Text style={s.description}>{tool.description}</Text>
                  <View style={s.card}>
                    {!builtin &&
                      toggleRow(
                        "启用工具",
                        tool.enabled,
                        (enabled) => edit({ scope: "tool", plugin: group.id, name: tool.name, enabled }),
                        !group.enabled,
                      )}
                    {builtin ? (
                      <View style={s.row}>
                        <Text style={s.label}>调用方式</Text>
                        <Text style={s.secondary}>{names[tool.effective]}</Text>
                      </View>
                    ) : (
                      row(
                        "调用方式",
                        () => go({ kind: "mode", id: group.id, name: tool.name }),
                        tool.mode === "inherit" ? "继承 · " + names[groupMode] : names[tool.mode],
                      )
                    )}
                    {row("参数和定义", () => go({ kind: "params", id: group.id, name: tool.name }))}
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
                        Alert.alert("删除工具及全部版本？", tool.title, [
                          { text: "取消" },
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
            {busy ? "正在保存…" : "已保存到主机，下次请求生效。"}
          </Text>
        )}
      </ScrollView>
    </View>
  );
}
const styles = (c: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.surface },
    entry: { paddingHorizontal: space.s4, minHeight: 54, flexDirection: "row", alignItems: "center", gap: space.s3 },
    heading: { fontSize: fontSize.lg, textAlign: "center", color: c.textPrimary, fontWeight: "600", flex: 1 },
    icon: { height: 44, width: 44, justifyContent: "center", alignItems: "center" },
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
    code: { color: c.textPrimary, fontSize: fontSize.sm, padding: space.s3 },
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
