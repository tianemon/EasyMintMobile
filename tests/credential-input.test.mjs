import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';

const compiled = ts.transpileModule(readFileSync(new URL('../src/components/CredentialInput.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;

function mount() {
  const jsx = (type, props) => ({ type, props });
  const slots = [], exports = {};
  let index, timeout, change;
  const deps = {
    react: {
      useState(initial) {
        const slot = slots[index++] ??= { value: initial };
        return [slot.value, value => { slot.value = value; }];
      },
      useRef: current => slots[index++] ??= { current },
      useEffect(run, keys) {
        const i = index++, old = slots[i];
        if (old && keys.every((key, n) => key === old.keys[n])) return;
        old?.cleanup?.();
        slots[i] = { keys, cleanup: run() };
      },
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { StyleSheet: { create: x => x }, Modal: 'modal', Pressable: 'button',
      AppState: { currentState: 'active', addEventListener(_, cb) { change = cb; return { remove() { change = null; } }; } } },
    '../theme/theme-context': { useTheme: () => ({ colors: {} }) },
    './Typography': { TextInput: 'input', Text: 'text' },
  };
  vm.runInNewContext(compiled, { exports, require: name => deps[name] ?? {},
    setTimeout: (callback, ms) => { assert.equal(ms, 15000); timeout = callback; }, clearTimeout: () => { timeout = null; },
  });
  return {
    render(props) {
      index = 0;
      const [input, eye] = exports.CredentialInput({ value: '', accessibilityLabel: 'Key', placeholder: '输入', ...props }).props.children;
      const [button, modal] = eye.type(eye.props)?.props.children ?? [];
      return { field: input.props, show: button?.props.onPress, hide: modal?.props?.onRequestClose, text: JSON.stringify(modal) };
    },
    expire: () => timeout(), background: () => change('background'),
  };
}

test('host secrets: dots are placeholder only, saved key has no eye, draft preview never updates value', async () => {
  const { render } = mount();
  const host = { configured: true, savedLength: 27, onChangeText: () => assert.fail('preview edited the key') };
  assert.equal(render({}).field.placeholder, '输入');
  assert.equal(render(host).field.placeholder, '•'.repeat(27));
  assert.equal(render({ configured:true }).field.placeholder, '已配置');
  assert.equal(render({ configured:true, savedLength:1e12 }).field.placeholder, '已配置');
  assert.equal(render(host).field.value, '');
  assert.equal(render(host).show, undefined);
  const draft = { ...host, value: 'example-draft' };
  await render(draft).show();
  assert.match(render(draft).text, /example-draft/);
  assert.equal(render(draft).field.secureTextEntry, true);
  render(draft).hide();
  assert.doesNotMatch(render(draft).text, /example-draft/);
});

test('local saved key is revealed explicitly and hidden on background, dismissal or timeout', async () => {
  let reads = 0;
  const props = { configured: true, readLocal: async () => { reads++; return 'example-local'; } };
  const app = mount();
  assert.equal(app.render(props).field.value, '');
  assert.equal(reads, 0);
  for (const dismiss of [app.background, app.expire, () => app.render(props).hide()]) {
    await app.render(props).show();
    assert.match(app.render(props).text, /example-local/);
    assert.equal(app.render(props).field.value, '');
    dismiss();
    assert.doesNotMatch(app.render(props).text, /example-local/);
  }
  assert.equal(reads, 3);
  let resolve;
  const pending = app.render({ ...props, readLocal: () => new Promise(done => { resolve = done; }) }).show();
  app.render(props).hide();
  resolve('too-late');
  await pending;
  assert.doesNotMatch(app.render(props).text, /too-late/);
});
