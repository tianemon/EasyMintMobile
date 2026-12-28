// Run the shipped component functions with inert native views. No Metro, clipboard,
// microphone or device. State changes become visible on the next explicit render.
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

const compiled = new Map();
export function component(file, name, { os = 'android', version = 34, target, mode = 'light', insets = 0, notice, overrides = {} } = {}) {
  const slots = [];
  let index;
  function useRef(value) {
    return slots[index++] ??= { current: value };
  }
  function effect(run, deps) {
    const ref = useRef();
    if (ref.current && deps && deps.length === ref.current.deps?.length &&
        deps.every((v, i) => Object.is(v, ref.current.deps[i]))) return;
    ref.current?.cleanup?.();
    ref.current = { deps, cleanup: run() };
  }
  const jsx = (type, props, key) => ({ type, props, key });
  const modules = {
    react: {
      useCallback(fn, deps) {
        const slot = useRef();
        if (!slot.current || deps.some((v,i)=>!Object.is(v,slot.current.deps[i]))) slot.current={fn,deps};
        return slot.current.fn;
      },
      memo: fn => fn, useRef, useEffect: effect, useLayoutEffect: effect,
      createContext: () => ({}), useContext: () => target,
      useState(value) {
        if (typeof value === 'function' && !slots[index]) value = value();
        const slot = useRef(value);
        return [slot.current, v => { slot.current = typeof v === 'function' ? v(slot.current) : v; }];
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx, Fragment: 'Fragment' },
    'react-native': {
      AppState: { addEventListener: () => ({ remove() {} }) },
      View: 'View', Pressable: 'Pressable', Modal: 'Modal', ScrollView: 'ScrollView',
      StyleSheet: { create: s => s }, Platform: { OS: os, Version: version },
    },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ bottom: insets }) },
    '../theme/theme-context': { useTheme: () => ({ colors: {}, shadow: {}, effectiveMode: mode }),
      useThemedStyles: () => new Proxy({}, { get: (_, key) => key }) },
    '../components/PickerSurface': { PickerSurface: 'PickerSurface' },
    '../components/ui-copy': { uiCopy: text => text },
    '../mibo/voice-samples': { voiceSample: () => undefined },
    '../mibo/voice-settings': {
      readLocalVoiceSettings: async () => ({ provider: 'openai', profile: {} }),
      voiceSelectionKey: () => 'openai', mobileVoiceOptions: () => [{ name: 'Example', id: 'a' }],
    },
    '../hooks/useComposerFocus': { useComposerFocus: () => useRef(null) },
    './Glass': { Glass: 'Glass' },
    './useTransientNotice': { useTransientNotice: () => ['', notice] },
    './icons': { iconSize: { nav: 14 } },
    '../voice/use-dictation-selection': { useDictationSelection: () => ({}) },
    '../voice/dictation-send': { dictationComposer: () => ({ cancel() {}, finishForSend: () => false }) },
    '../session/thinking': { THINKING_LABELS: { high: '高', low: '低' } },
  };
  if (!compiled.has(file)) {
    const source = readFileSync(new URL('../src/' + file + '.tsx', import.meta.url), 'utf8');
    const js = ts.transpileModule(source, { compilerOptions: {
      jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
    } }).outputText;
    compiled.set(file, new vm.Script(js, { filename: file }));
  }
  const exports = {};
  compiled.get(file).runInNewContext({ exports, require: key => overrides[key] ?? modules[key] ?? {}, AbortController });
  return (props = {}) => {
    index = 0;
    return exports[name](props);
  };
}

export function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  return tree?.props ? [tree, ...nodes(tree.props.children)] : [];
}

export function composer(options) {
  const render = component('components/Composer', 'Composer', options);
  return args => nodes(render({
    draft: '草稿', dictationOwner: 'session-a', attachments: [], permission: 'standard',
    permissionLabel: '标准', contextWindow: null, contextPercent: null, thinking: 'low', thinkingOptions: [],
    onControlChange() {}, ...args,
  }));
}
