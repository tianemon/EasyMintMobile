import { useCallback, useEffect, useRef, useState } from "react";
import { Modal, View, ScrollView, Pressable, Switch, StyleSheet, Alert } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Text, TextInput } from "../components/Typography";
import { Button } from "../components/Button";
import { ChevronIcon } from "../components/icons";
import { useTheme, useThemedStyles } from "../theme/theme-context";
import { fontSize, space, radius, type ThemeColors } from "../theme/tokens";
import type { ModeChoice, PluginEdit, PluginSettings } from "../mibo/plugins";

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
function Mode({
  value,
  parent,
  label,
  disabled,
  change,
}: {
  value: ModeChoice;
  parent?: ModeChoice;
  label: string;
  disabled: boolean;
  change: (m: ModeChoice) => void;
}) {
  const [open, set] = useState(false);
  const s = useThemedStyles(styles),
    { colors } = useTheme();
  const title = (v: ModeChoice) => (v === "inherit" && parent ? "继承 · " + names[parent] : names[v]);
  return (
    <View>
      <Pressable
        style={s.row}
        accessibilityRole="button"
        accessibilityState={{ expanded: open, disabled }}
        disabled={disabled}
        onPress={() => set(!open)}
      >
        <Text style={s.sub}>{label}</Text>
        <Text style={[s.link, disabled && s.disabled]}>{title(value)}</Text>
        <ChevronIcon size={14} color={colors.textSecondary} direction={open ? "down" : "right"} />
      </Pressable>
      {open && !disabled && (
        <View style={s.options}>
          {(parent ? ["inherit" as const, ...modes] : modes).map((m) => (
            <Pressable
              accessibilityRole="radio"
              accessibilityState={{ checked: m === value }}
              key={m}
              onPress={() => {
                set(false);
                if (m !== value) change(m);
              }}
              style={[s.option, m === value && s.selected]}
            >
              <Text style={m === value ? s.link : s.label}>{title(m)}</Text>
            </Pressable>
          ))}
        </View>
      )}
    </View>
  );
}
export function MiBoPlugins({ rpc, id, revision }: Props) {
  const [open, set] = useState(false);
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
          onRequestClose={() => set(false)}
        >
          <Panel key={id} rpc={rpc} id={id} revision={revision} close={() => set(false)} />
        </Modal>
      )}
    </>
  );
}
function Panel({ rpc, id, revision, close }: Props & { close: () => void }) {
  const [data, set] = useState<PluginSettings>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [saved, done] = useState(false);
  const [query, filter] = useState(""),
    [show, toggle] = useState(false),
    [expanded, expand] = useState("");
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
  const groups = (data?.groups ?? [])
    .filter((g) => show || g.source !== "builtin")
    .map((g) => ({
      ...g,
      tools: g.tools.filter((t) => [g.title, t.title, t.name, t.description].some((v) => v.toLowerCase().includes(q))),
    }))
    .filter((g) => g.tools.length || !q);
  const sw = (label: string, value: boolean, onChange: (v: boolean) => void, disabled = false) => (
    <View style={s.row}>
      <Text style={s.label}>{label}</Text>
      <Switch accessibilityLabel={label} value={value} disabled={disabled} onValueChange={onChange} />
    </View>
  );
  return (
    <View style={[s.screen, { paddingTop: insets.top }]}>
      <View style={s.entry}>
        <Pressable onPress={close} accessibilityLabel="返回设置" accessibilityRole="button" hitSlop={12}>
          <ChevronIcon direction="left" size={20} color={colors.textPrimary} />
        </Pressable>
        <Text style={s.heading}>插件</Text>
        <Button compact secondary label="刷新" disabled={busy} onPress={() => void load()} />
      </View>
      <ScrollView
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[s.list, { paddingBottom: insets.bottom + space.s4 }]}
      >
        {!!error && (
          <Text accessibilityRole="alert" style={s.error}>
            {error}
          </Text>
        )}
        {!data && !error && <Text style={s.sub}>正在读取插件…</Text>}
        {data && (
          <>
            <View style={s.card}>
              <Mode
                value={data.defaultMode}
                label="默认调用方式"
                disabled={busy}
                change={(v) => {
                  if (v !== "inherit") edit({ scope: "settings", defaultMode: v });
                }}
              />
              {sw("工具搜索", data.search, (v) => edit({ scope: "settings", search: v }), busy)}
              {sw("代码模式", data.code, (v) => edit({ scope: "settings", code: v }), busy)}
              <Text style={s.hint}>
                直接加载随请求提供工具定义。按需搜索在匹配后加载，代码模式允许脚本组合调用。选择后会自动打开所需入口。
              </Text>
              {data.code && <Text style={s.hint}>脚本可以调用支持组合的工具，包括已注册的延迟工具。</Text>}
            </View>
            {(saved || busy) && (
              <Text accessibilityLiveRegion="polite" style={s.sub}>
                {busy ? "正在保存…" : "已保存到主机，新设置从下次请求开始加载。"}
              </Text>
            )}
            <TextInput
              style={s.input}
              placeholder="搜索插件、工具或用途"
              placeholderTextColor={colors.textSecondary}
              value={query}
              onChangeText={filter}
              autoCapitalize="none"
              autoCorrect={false}
            />
            {sw("显示内置工具", show, toggle)}
            {!groups.length && <Text style={s.hint}>未找到匹配的工具</Text>}
            {groups.map((g) => {
              const builtin = g.source === "builtin",
                parent = g.mode === "inherit" ? data.defaultMode : g.mode;
              return (
                <View key={g.id} style={s.card}>
                  {builtin ? (
                    <Text style={s.label}>内置工具 · 只读 · {g.tools.length}</Text>
                  ) : (
                    <>
                      {sw(
                        g.title + " · " + g.tools.length,
                        g.enabled,
                        (enabled) => edit({ scope: "plugin", plugin: g.id, enabled }),
                        busy,
                      )}
                      <Mode
                        label="插件默认方式"
                        value={g.mode}
                        parent={data.defaultMode}
                        disabled={busy || !g.enabled}
                        change={(mode) => edit({ scope: "plugin", plugin: g.id, mode })}
                      />
                    </>
                  )}
                  {!g.tools.length && <Text style={s.hint}>还没有自建工具。可以请 MiBo 制作一个去重计数工具。</Text>}
                  {g.tools.map((t) => {
                    const key = g.id + "/" + t.name,
                      visible = expanded === key;
                    const base = { scope: "tool" as const, plugin: g.id, name: t.name };
                    return (
                      <View key={key} style={s.item}>
                        <View style={s.row}>
                          <Pressable
                            style={s.name}
                            accessibilityRole="button"
                            accessibilityState={{ expanded: visible }}
                            onPress={() => expand(visible ? "" : key)}
                          >
                            <ChevronIcon
                              direction={visible ? "down" : "right"}
                              size={14}
                              color={colors.textSecondary}
                            />
                            <Text style={s.label}>{t.title}</Text>
                          </Pressable>
                          {builtin ? (
                            <Text style={s.link}>{names[t.effective]}</Text>
                          ) : (
                            <Switch
                              accessibilityLabel={t.title}
                              disabled={busy || !g.enabled}
                              value={t.enabled}
                              onValueChange={(enabled) => edit({ ...base, enabled })}
                            />
                          )}
                        </View>
                        {t.title !== t.name && (
                          <Text selectable style={s.sub}>
                            {t.name}
                          </Text>
                        )}
                        <Text numberOfLines={visible ? undefined : 2} style={s.hint}>
                          {t.description}
                        </Text>
                        {!builtin && (
                          <Mode
                            value={t.mode}
                            parent={parent}
                            label="调用方式"
                            disabled={!t.enabled || !g.enabled || busy}
                            change={(mode) => edit({ ...base, mode })}
                          />
                        )}
                        {t.enabled && g.enabled && t.effective === "hidden" && (
                          <Text style={s.error}>所需入口已关闭</Text>
                        )}
                        {visible && (
                          <>
                            <Text selectable style={s.hint}>
                              {JSON.stringify(t.parameters, null, 2)}
                            </Text>
                            {t.revision && (
                              <>
                                <Text style={s.hint}>版本 {t.revision}</Text>
                                <View style={s.options}>
                                  {t.versions
                                    ?.filter((v) => v !== t.revision)
                                    .map((v) => (
                                      <Button
                                        compact
                                        secondary
                                        key={v}
                                        label={"恢复版本 " + v}
                                        disabled={busy}
                                        onPress={() =>
                                          Alert.alert("恢复版本 " + v + "？", t.name, [
                                            { text: "取消" },
                                            {
                                              text: "恢复",
                                              onPress: () =>
                                                edit({
                                                  scope: "rollback",
                                                  name: t.name,
                                                  revision: t.revision!,
                                                  version: v,
                                                }),
                                            },
                                          ])
                                        }
                                      />
                                    ))}
                                  <Button
                                    compact
                                    danger
                                    label="删除"
                                    disabled={busy}
                                    onPress={() =>
                                      Alert.alert("删除工具及全部版本？", t.name, [
                                        { text: "取消" },
                                        {
                                          text: "删除",
                                          style: "destructive",
                                          onPress: () => edit({ scope: "remove", name: t.name, revision: t.revision! }),
                                        },
                                      ])
                                    }
                                  />
                                </View>
                              </>
                            )}
                          </>
                        )}
                      </View>
                    );
                  })}
                </View>
              );
            })}
          </>
        )}
      </ScrollView>
    </View>
  );
}
const styles = (c: ThemeColors) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: c.surface },
    entry: { paddingHorizontal: space.s4, minHeight: 54, flexDirection: "row", alignItems: "center", gap: space.s3 },
    heading: { fontSize: fontSize.lg, color: c.textPrimary, fontWeight: "600", flex: 1 },
    list: { padding: space.s4, gap: space.s3 },
    card: { padding: space.s3, backgroundColor: c.card, borderRadius: radius.lg, gap: space.s1 },
    row: { flexDirection: "row", alignItems: "center", minHeight: 44, gap: space.s2 },
    name: { flex: 1, flexDirection: "row", alignItems: "center", minHeight: 44, gap: space.s2 },
    item: { backgroundColor: c.surfaceAlt, padding: space.s3, borderRadius: radius.lg, marginTop: space.s2 },
    label: { flex: 1, fontSize: fontSize.base, color: c.textPrimary },
    sub: { flexShrink: 1, marginRight: "auto", fontSize: fontSize.sm, color: c.textSecondary },
    link: { color: c.accent, fontSize: fontSize.sm },
    disabled: { color: c.textSecondary },
    hint: { color: c.textSecondary, fontSize: fontSize.sm, lineHeight: 21 },
    error: { color: c.danger, fontSize: fontSize.sm },
    input: {
      backgroundColor: c.card,
      borderRadius: radius.lg,
      color: c.textPrimary,
      fontSize: fontSize.base,
      paddingHorizontal: space.s3,
      minHeight: 44,
    },
    options: { flexDirection: "row", flexWrap: "wrap", gap: space.s2 },
    option: { justifyContent: "center", minHeight: 44, paddingHorizontal: space.s3, borderRadius: radius.lg },
    selected: { backgroundColor: c.successSoft },
  });
