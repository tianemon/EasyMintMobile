import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as parser from '../src/mibo/channel-screenshot.ts';

const line = (text, confidence = 89, y = 0) => ({ text, confidence, x: 0, y, height: 20, width: 120 });
const fields = [{ key: 'clientId', secret: false }, { key: 'clientSecret', secret: true }];
const rows = [line('Client ID：ding123456'), line('Client Secret', 90, 80), line('MockExampleKey55', 92, 103)];

test('only recognized, unambiguous, correctly masked fields may enter a credential draft', () => {
  assert.deepEqual(parser.screenshotDraft('dingtalk', fields, rows, {}, []), {
    clientId: 'ding123456', clientSecret: 'MockExampleKey55',
  });
  assert.deepEqual(parser.screenshotDraft('dingtalk', fields, rows, {}, ['clientSecret']), { clientId: 'ding123456' });
  for (const unsafe of [
    [line('Client Secret: ***hidden****')], [line('Client Secret: XXXXXXXXXXXXXXXX')],
    [line('Client ID: ding123456', 49)], [line('Client ID: ding123456'), line('Client ID: ding999999')],
    [line('client secret'), line('firstMockValue', 90, 25), line('otherMockValue', 88, 40)],
  ]) assert.deepEqual(parser.screenshotDraft('dingtalk', fields, unsafe, {}, []), {});
  assert.deepEqual(parser.screenshotDraft('dingtalk', fields, rows, { clientId: 'editing' }, []), {});
  assert.deepEqual(parser.screenshotDraft('weixin', fields, rows, {}, []), {});
  assert.deepEqual(parser.screenshotDraft('wecom', [{ key: 'secret', secret: false }], [line('Secret: MockExampleKey55')], {}, []), {});
});

const source = readFileSync(new URL('../src/screens/ConnectionScreenshot.tsx', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const jsx = (type, props) => ({ type, props });
function form(scanner) {
  const exports = {}, refs = [], state = [], cleanups = [];
  let index = 0;
  const deps = {
    react: {
      useState: value => { const i = index++; return [state[i] ?? value, changed => { state[i] = changed; }]; },
      useRef: current => refs[index++] ??= { current },
      useLayoutEffect: effect => cleanups.push(effect()),
    },
    'react/jsx-runtime': { jsx, jsxs: jsx }, 'react-native': { Platform: { OS: 'android' }, View: 'view' },
    'expo-modules-core': { requireOptionalNativeModule: () => scanner },
    '../mibo/channel-screenshot': parser, '../components/Button': { Button: 'button' },
    '../components/Typography': { Text: 'text' },
    '../theme/theme-context': { useTheme: () => ({ colors: {} }) }, '../theme/tokens': { space: {}, fontSize: {} },
  };
  vm.runInNewContext(compiled, { exports, require: name => deps[name] });
  const fills = [];
  return {
    fills,
    close() { cleanups.at(-1)(); },
    render(values = {}) {
      index = 0;
      const form = exports.ConnectionScreenshot({ channel: { id: 'dingtalk', fields, revision: 4 },
        draft: { values, clearSecrets: [] }, onFill: values => fills.push(structuredClone(values)) });
      return { pick: form.props.children[0]?.props.onPress, text: form.props.children[1].props.children };
    },
  };
}

test('local OCR action fills draft only, does not echo secrets, discards stale results, and fails safely', async () => {
  const app = form({ pickAndRead: async () => rows });
  app.render().pick();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(app.fills, [{ clientId: 'ding123456', clientSecret: 'MockExampleKey55' }]);
  assert.ok(!app.render().text.includes('MockExampleKey55'));
  const late = form({ pickAndRead: async () => rows });
  late.render().pick();
  late.close();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(late.fills, []);
  const changed = form({ pickAndRead: async () => rows });
  changed.render().pick();
  changed.render({ clientSecret: 'typed' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(changed.fills, []);
  const broken = form({ pickAndRead: async () => { throw Error('hidden details'); } });
  broken.render().pick();
  await new Promise(resolve => setImmediate(resolve));
  assert.ok(!broken.render().text.includes('hidden details'));
  assert.ok(form(null).render().text.includes('手动'));
});
