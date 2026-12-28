import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import ts from "typescript";

test("MiBo plugin panel uses the selected host, hides built-ins and edits individual tools", async () => {
  const source = readFileSync(new URL("../src/screens/MiBoPlugins.tsx", import.meta.url), "utf8");
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  const jsx = (type, props) => ({ type, props });
  const effects = [],
    state = [];
  let index = 0;
  const hooks = {
    useCallback: (fn) => fn,
    useState: (v) => {
      const k = index++;
      if (!(k in state)) state[k] = v;
      return [
        state[k],
        (x) => {
          state[k] = x;
        },
      ];
    },
    useRef: (v) => {
      const k = index++;
      return (state[k] ??= { current: v });
    },
    useEffect: (fn) => {
      if (!state[index++]) {
        state[index - 1] = true;
        effects.push(fn);
      }
    },
  };
  const dialogs = [];
  const deps = {
    "../components/dialogs": {showDialog: (...args)=>dialogs.push(args)},
    "./MiBoPackageHost":{usePackages:()=>({}),usePackageSlot:()=>[]},
    "../theme/tokens": { space: { s4: 16 } },
    "react/jsx-runtime": { jsx, jsxs: jsx, Fragment: "fragment" },
    react: hooks,
    "../components/NeutralSwitch": { NeutralSwitch: "switch" },
    "react-native": {
      Modal: "modal",
      View: "view",
      ScrollView: "scroll",
      Pressable: "button",
      StyleSheet: { create: (v) => v },
    },
    "react-native-safe-area-context": { useSafeAreaInsets: () => ({ top: 0, bottom: 0 }) },
    "../theme/theme-context": { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) },
    "../components/Typography": { Text: "text", TextInput: "input" },
  };
  const exports = {};
  vm.runInNewContext(outputText, { exports, Error, require: (k) => deps[k] ?? {} });
  const requests = [];
  let unavailable = false;
  const item = {
    name: "sample",
    title: "标签助手",
    mode: "inherit",
    description: "按行整理",
    enabled: true,
    effective: "direct",
  };
  const localTools = [item];
  const rpc = async (id, method, [request]) => {
    requests.push({ id, method, request });
    if (unavailable) throw Error("插件列表不可用");
    if (request.change) Object.assign(item, { enabled: request.change.enabled });
    return {
      generation: "G",
      revision: 5,
      defaultMode: "direct",
      code: false,
      search: false,
      groups: [
        { source: "local", title: "MiBo 自建", id: "local", enabled: true, mode: "inherit", tools: localTools },
        { source: "package", title: "视频剪辑", id: "video", enabled: true, pack: {version:"1.0",versions:[]}, tools: [] },
        {
          source: "builtin",
          title: "内置工具",
          id: "builtin",
          enabled: true,
          tools: [{ ...item, title: "内部助手", name: "internal" }],
        },
      ],
    };
  };
  const props = { features: () => jsx("features", {}), rpc, id: "host-A", revision: 1 };
  const walk = (n) => (Array.isArray(n) ? n.flatMap(walk) : n?.props ? [n, ...walk(n.props.children)] : []);
  const render = () => {
    index = 0;
    const nodes = walk(exports.MiBoPlugins(props));
    const panel = nodes.find((n) => n.type?.name === "Panel");
    return panel ? walk(panel.type(panel.props)) : nodes;
  };
  render()
    .find((t) => t.type === "button")
    .props.onPress();
  render();
  for (const e of effects) e();
  await new Promise((resolve) => setImmediate(resolve));
  const toggle = (title) => render().find((n) => n.type === "switch" && n.props.accessibilityLabel === title);
  assert.equal(requests[0].method, "plugins");
  assert.equal(requests[0].id, "host-A");
  const press = (title) =>
    render()
      .find((n) => n.type === "button" && n.props.accessibilityLabel === title)
      .props.onPress();
  const contains = (text) =>
    render().some((n) => n.type === "text" && JSON.stringify(n.props.children)?.includes(text));
  assert.equal(contains("内部助手"), false);
  assert.equal(contains("标签助手"), true);
  assert.equal(contains("MiBo 自建"), false);
  assert.equal(contains("导入插件"), false);
  assert.ok(toggle("视频剪辑"));
  press("什么是独立工具");
  assert.match(dialogs[0][1], /单独注册/);
  assert.equal(contains("工具搜索"), false);
  toggle("显示内置工具").props.onValueChange(true);
  press("内置工具");
  assert.equal(contains("内部助手"), true);
  assert.equal(toggle("内部助手"), undefined);
  assert.equal(requests.length, 1);
  press("返回");
  assert.equal(render().some(n=>n.props.accessibilityLabel==="加载设置"),false);
  assert.equal(toggle("工具搜索"),undefined);
  assert.equal(toggle("代码模式"),undefined);

  assert.ok(toggle("标签助手"));
  assert.equal(contains("默认调用方式"),false);
  assert.equal(contains("直接加载"),false);
  press("标签助手");
  assert.equal(contains("参数和定义"),false);
  assert.equal(contains("调用方式"),false);
  assert.ok(contains("按行整理"));
  press("返回");
  toggle("标签助手").props.onValueChange(false);
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(JSON.parse(JSON.stringify(requests[1].request)), {
    instanceId: "host-A",
    generation: "G",
    revision: 5,
    change: { scope: "tool", plugin: "local", name: "sample", enabled: false },
  });
  assert.equal(toggle("标签助手").props.value, false);
  localTools.pop();
  press("刷新");
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(contains("独立工具"), false);
  assert.ok(toggle("视频剪辑"));
  const search = render().find(n=>n.type==="input");
  search.props.onChangeText("剪辑");
  assert.ok(toggle("视频剪辑"));
  assert.equal(contains("还没有工具"),false);
  // Enter directly from the grid on a host without the plugin listing API.
  state.length = effects.length = 0;
  unavailable = true;
  let closed = false;
  props.onClose = () => { closed = true; };
  render();
  for (const e of effects) e();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(contains("插件列表不可用"), true);
  assert.ok(render().some(n => n.type === "features"));
  press("返回");
  assert.equal(closed, true);
});
