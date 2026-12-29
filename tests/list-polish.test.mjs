import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as layout from '../src/theme/layout.ts';
import * as clock from '../src/session/session-time.ts';
import { ProjectSessionActivity, isProjectSessionRunning } from '../src/session/project-session-activity.ts';

// Render the actual row and screen functions. Only platform views and theme hooks are stubbed.
function component(path, stubs = {}) {
  const js = ts.transpileModule(readFileSync(new URL('../src/' + path + '.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  const jsx = (type, props) => ({ type, props });
  const deps = {
    react: { useRef: current => ({ current }) },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { StyleSheet: { create: s => s }, Platform: { OS: 'android' } },
    'react-native-safe-area-context': { useSafeAreaInsets: () => ({ top: 24, bottom: 0 }) },
    '../theme/theme-context': { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) },
    './icons': { iconSize: { nav: 14 } },    '../components/Header': { HEADER_HEIGHT: 44 },    '../theme/layout': layout,
    '../session/session-time': clock,
    '../session/project-session-activity': { isProjectSessionRunning },
    '../session/useProjectSessionActivity': { useVisibleSessionActivity: (activity, projectId) => activity.snapshot(projectId) },
    ...stubs,
  };
  vm.runInNewContext(js, { exports, require: name => deps[name] ?? {} });
  return exports;
}

test('session rows reserve one running status slot without adding snippets or counts', () => {
  const { SessionRow } = component('components/SessionRow');
  for (const [title, expected] of [['  版本\n发布  ', '版本 发布'], ['  ', '未命名会话']]) {
    const session = { title, updatedAt: Date.now(), messageCount: 27, lastMessage: 'private context' };
    const row = SessionRow({ session });
    const [name, meta] = row.props.children;
    const [status, time] = meta.props.children;
    assert.equal(status.props.children, false);
    assert.equal(name.props.children, expected);
    assert.equal(name.props.numberOfLines, 1);
    assert.match(time.props.children, /^\d{2}:\d{2}$/);
    assert.equal(row.props.children.length, 2);
    assert.equal(row.props.delayLongPress, 450);
    const running = SessionRow({ session, running: true });
    const [runningSlot, runningTime] = running.props.children[1].props.children;
    assert.equal(runningSlot.props.style, status.props.style);
    assert.equal(running.props.accessibilityState.busy, true);
    assert.match(running.props.accessibilityLabel, /正在执行/);
    assert.equal(typeof runningSlot.props.children.type, 'function');
    assert.equal(runningTime.props.children, time.props.children);
  }
});

test('project/session entry points preserve opening, refresh, archive filtering and long press', () => {
  const rows = component('components/SessionRow');
  const project = { id: 'p', name: 'EasyMint', open: true, status: 'development' };
  const current = { sessionId: 's', title: '整理文档' };
  const events = [];
  const activity = new ProjectSessionActivity();
  activity.receive({ channel: 'session:running-changed', eventSequence: 19,
    data: { projectId: 'p', sessionId: 's', running: true } }, { projectId: 'p', sessionId: 's' });
  const props = { activity, connection: 'connected', blurTarget: { current: null }, onBack: () => {}, onOpenSettings: () => {},
    projects: [project], project, sessions: [current, { sessionId: 'x', archivedAt: 1 }],
    onOpenProject: p => events.push(p.id), onRefresh: () => events.push('refresh'),
    onOpenSession: s => events.push(s.sessionId), onLongPressSession: s => events.push('menu:' + s.sessionId),
  };
  const getList = name => {
    const mod = component('screens/' + name, {
      '../components/SessionRow': rows,
      '../components/BottomPull': { BottomPull: 'pull', listOverScrollMode: 'never' },
    });
    const body = mod[name](props).props.children;
    const [backdrop, header] = body.type(body.props).props.children;
    assert.ok(header.props.blurTarget);
    assert.equal(header.props.onBack, props.onBack);
    assert.equal(header.props.onOpenSettings, props.onOpenSettings);
    assert.ok(!header.props.solidSettings && !header.props.solidRight);
    const [, pull] = backdrop.props.children;
    assert.equal(pull.type, 'pull');
    const list = pull.props.children.props;
    assert.equal(list.overScrollMode, 'never');
    assert.equal(list.data.length, 1);
    const row = list.renderItem({ item: list.data[0] });
    return [list, row.type(row.props).props];
  };
  const [, folder] = getList('ProjectsScreen');
  assert.match(folder.accessibilityLabel, /EasyMint，电脑端已打开/);
  assert.equal(JSON.stringify(folder.children).includes('development'), false);
  folder.onPress();
  const [list, row] = getList('SessionsScreen');
  assert.equal(row.accessibilityState.busy, true);
  props.connection = 'disconnected';
  assert.equal(getList('SessionsScreen')[1].accessibilityState, undefined);
  list.refreshControl.props.onRefresh();
  row.onPress();
  row.onLongPress();
  assert.deepEqual(events, ['p', 'refresh', 's', 'menu:s']);
});

test('only Android builds with the new native view replace platform overscroll', () => {
  for (const [OS, supported] of [['android', true], ['android', false], ['ios', true]]) {
    const mod = component('components/BottomPull', {
      'react-native': { StyleSheet: { create: s => s }, Platform: { OS }, View: 'View' },
      'expo-modules-core': {
        requireOptionalNativeModule: () => ({ supportsBottomPull: supported }),
        requireNativeViewManager: (_, name) => name,
      },
    });
    const wrapper = mod.BottomPull({ inverted: true, pullEnabled: false, children: 'chat' });
    const native = OS === 'android' && supported;
    assert.equal(mod.listOverScrollMode, native ? 'never' : undefined);
    assert.equal(wrapper.type, native ? 'BottomPull' : 'View');
    assert.equal(wrapper.props.children, 'chat');
    if (native) {
      assert.equal(wrapper.props.inverted, true);
      assert.equal(wrapper.props.pullEnabled, false);
    }
  }
});


test('the add-device action uses Lucide Scan Square while opening the same pairing scanner', () => {
  const home = readFileSync(new URL('../src/screens/HomeScreen.tsx',import.meta.url),'utf8');
  assert.match(home, /fabInner: \{ width: listFabSize, height: listFabSize, borderRadius: listFabSize \/ 2,/);
  assert.match(home, /import \{ ScanSquare \} from 'lucide-react-native'/);
  assert.match(home, /<PressableScale accessibilityLabel="添加设备" onPress=\{props\.onAddDevice\}[^>]*>[\s\S]*?<ScanSquare size=\{22\} strokeWidth=\{2\}/);
});
