import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as connections from '../src/mibo/host-connections.ts';
import * as access from '../src/mibo/settings-edit.ts';
import * as interaction from '../src/mibo/interaction.ts';
const { readConnections, editChannel, channelPatch, localQr } = connections;

const host = { instanceId: 'A', deviceId: 'phone', url: 'https://test.invalid:8443', fingerprint: 'a'.repeat(64), pairedAt: 1 };
const channel = {
  id: 'feishu', name: '飞书', description: '长连接', enabled: true, status: 'connected', revision: 3,
  fields: [
    { key: 'appId', label: '应用 ID', secret: false, required: true },
    { key: 'appSecret', label: '密钥', secret: true, required: true },
  ],
  values: { appId: 'demo' }, configuredSecrets: ['appSecret'], secretLengths: { appSecret: 37 }, allowedSenders: [], lastSenderId: 'user-1',
};
const snapshot = (...channels) => ({ instanceId: 'A', channels });
const patch = partial => channelPatch('A', channel, { ...editChannel(channel), ...partial });

test('reject wrong pairing, stale receipt, duplicate or unsafe fields; never echo returned credentials', () => {
  const data = snapshot({ ...channel, values: { appId: 'demo', appSecret: 'unexpected', other: 'private' } });
  assert.deepEqual(readConnections(data, 'A').channels[0].values, { appId: 'demo' });
  assert.equal(readConnections(data, 'B'), undefined);
  assert.equal(readConnections(data, 'A', { id: 'feishu', revision: 3 }), undefined);
  assert.equal(readConnections(data, 'A', { id: 'weixin', revision: 0 }), undefined);
  assert.equal(readConnections(snapshot(channel, channel), 'A'), undefined);
  for (const key of ['appId', 'constructor', '__proto__']) {
    const fields = [...channel.fields, { ...channel.fields[0], key }];
    assert.equal(readConnections(snapshot({ ...channel, fields }), 'A'), undefined);
  }
  assert.equal(readConnections(snapshot({ ...channel, lastSenderId: 'id,second' }), 'A'), undefined);
});

test('sparse credentials, explicit clear, default deny and sender/account boundaries', () => {
  assert.equal(patch({}).changed, false);
  assert.deepEqual(patch({ values: { appId: 'demo', appSecret: '   ' } }).patch, {
    instanceId: 'A', id: 'feishu', revision: 3, enabled: true, allowedSenders: [], values: {},
  });
  assert.deepEqual(patch({ values: { appId: 'demo', appSecret: ' replacement ' } }).patch.values, { appSecret: 'replacement' });
  assert.ok(patch({ clearSecrets: ['appSecret'] }).error);
  assert.deepEqual(patch({ enabled: false, clearSecrets: ['appSecret'] }).patch.clearSecrets, ['appSecret']);
  assert.ok(patch({ revision: 2 }).error);
  assert.deepEqual(patch({senders:'retired'}).patch.allowedSenders,[]);
  const previous={...channel,allowedSenders:['old-member'],ownerSenderId:'me',autoWake:true};
  assert.deepEqual(channelPatch('A',previous,editChannel(previous)).patch.allowedSenders,['me']);
  const next={...editChannel(previous),values:{appId:'replacement'}};
  assert.deepEqual(channelPatch('A',previous,next).patch.allowedSenders,[]);
});

test('QR matrix stays local, uses full quiet zone and handles an oversized payload', () => {
  const qr = localQr('test');
  assert.equal(qr.size, 29);
  assert.match(qr.path, /^M4 4h7v1H4z/);
  assert.ok(qr.path.includes('M18 4h7v1H18z'));
  assert.equal(localQr('a'.repeat(4096)), undefined);
});

test('native chat and config RPC pin the certificate and cannot forward a credential-bearing POST on redirect', () => {
  const source = readFileSync(new URL('../modules/mibo-link/android/src/main/java/expo/modules/mibolink/MiBoLinkModule.kt', import.meta.url), 'utf8');
  const request = source.slice(source.indexOf('AsyncFunction("request")'), source.indexOf('call.enqueue('));
  assert.match(request, /clientFor\(fingerprint\)/);
  assert.match(request, /request.url.encodedPath in setOf\("\/chat", "\/config"\)\)\s+client.newBuilder\(\).followRedirects\(false\).followSslRedirects\(false\)/);
});

// Exercise the actual settings handlers with a fake pairing, transport, hooks and scheduler.
// No app, network, native runtime or device needed.
const compiled = ts.transpileModule(readFileSync(new URL('../src/screens/MiBoConnections.tsx', import.meta.url), 'utf8'), {
  compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const jsx = (type, props, key) => ({ type, props, key });
const flush = () => new Promise(resolve => setImmediate(resolve));

function mount(overrides = {}) {
  const calls = [], timers = new Map(), scopes = new Map();
  const lifecycle = new Set();
  let state, index, unmounted = false;
  function memo(make, dependencies, effect = false) {
    const slot = index++;
    const old = state[slot];
    if (!old || dependencies.some((v, i) => v !== old.dependencies[i])) {
      if (effect) old?.value?.();
      state[slot] = { dependencies, value: make(), effect };
    }
    return state[slot].value;
  }
  const deps = {
    react: {
      useState: initial => {
        const slot = state[index++] ??= { value: initial };
        return [slot.value, value => { assert.ok(!unmounted); slot.value = value; }];
      },
      useRef: current => state[index++] ??= { current },
      useCallback: (f, d) => memo(() => f, d), useMemo: memo, useEffect: (f, d) => memo(f, d, true),
    },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Keyboard: { dismiss() {} }, AppState: { currentState: 'active',
      addEventListener: (_, callback) => { lifecycle.add(callback); return { remove() { lifecycle.delete(callback); } }; } } },
    'react-native-svg': { default: 'svg' }, '../components/Button': { Button: 'button' },
    './MiBoHosts': { MiBoSettingLabel: 'key-label' },
    '../components/Typography': { TextInput: 'input' },
    '../theme/theme-context': { useTheme: () => ({ colors: {} }), useThemedStyles: () => ({}) },
    '../theme/tokens': { radius: { lg: 8 } },
    '../mibo/interaction': interaction, '../mibo/host-connections': connections, '../mibo/settings-edit': access,
  };
  const credentials = {};
  vm.runInNewContext(ts.transpileModule(readFileSync(new URL('../src/components/CredentialInput.tsx', import.meta.url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    exports: credentials, require: name => name === 'react-native' ? { ...deps[name], StyleSheet: { create: x => x } }
      : name === './Typography' ? deps['../components/Typography'] : deps[name] ?? {},
  });
  deps['../components/CredentialInput'] = credentials;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, require: name => deps[name] ?? {},
    setTimeout: (callback, delay) => { timers.set(callback, delay); return callback; },
    clearTimeout: id => timers.delete(id),
  });
  const props = {
    active: host, status: { instanceId: 'A', access: { manage: true } }, phase: 'connected',
    rpcForPairing: (pairing, method, args) => new Promise((resolve, reject) =>
      calls.push({ pairing, method, args: structuredClone(args), resolve, reject })), ...overrides,
  };
  function render() {
    const nodes = [], text = [];
    function walk(node) {
      if (typeof node === 'string') { text.push(node); return; }
      if (Array.isArray(node)) { node.forEach(walk); return; }
      if (!node || !node.props) return;
      if (typeof node.type === 'function') {
        const key = node.type.name + ':' + (node.key ?? node.props.channel?.id ?? '');
        if (!scopes.has(key)) scopes.set(key, []);
        state = scopes.get(key);
        index = 0;
        walk(node.type(node.props));
        return;
      }
      nodes.push(node);
      walk(node.props.children);
    }
    walk(jsx(exports.MiBoConnections, props));
    return {
      text: text.join(' '),
      toggle: label => nodes.find(n => n.props.label === label && n.props.toggle)?.props.toggle,
      button: label => nodes.find(n => n.type === 'button' && n.props.label === label)?.props,
      field: label => nodes.find(n => n.props.accessibilityLabel === label)?.props,
    };
  }
  const close = () => {
    unmounted = true;
    for (const scope of scopes.values()) for (const slot of scope) if (slot?.effect) slot.value?.();
  };
  return { calls, render, close, timers, props, setState: state => lifecycle.forEach(listener => listener(state)) };
}

test('manager permission + pinned HTTPS required before fetching any configuration', () => {
  for (const overrides of [
    { active: undefined }, { active: { ...host, url: 'http://localhost' } },
    { active: { ...host, fingerprint: '' } }, { active: { ...host, url: 'https://test.invalid/other' } },
    { phase: 'connecting' }, { status: { instanceId: 'A', access: { manage: false } } },
    { status: { instanceId: 'B', access: { manage: true } } }, { status: undefined, phase: 'revoked' },
  ]) {
    const app = mount(overrides);
    app.render();
    assert.equal(app.calls.length, 0);
  }
});

test('no sender list, save credentials only on explicit save, ignore duplicate tap, block stale draft on conflict and clear on revocation', async () => {
  const app = mount();
  app.render();
  assert.equal(app.calls[0].pairing, host);
  assert.equal(app.calls[0].method, 'host-connections');
  app.calls[0].resolve(snapshot(channel));
  await flush();
  assert.equal(app.render().field('密钥').secureTextEntry, undefined);
  assert.equal(app.render().field('密钥').placeholder, '•'.repeat(37));
  assert.equal(app.render().field('密钥').value, '');
  assert.equal(app.render().field('应用 ID').value, 'demo');
  assert.equal(app.render().field('显示密钥'), undefined);
  assert.equal(app.render().button('保存').disabled, true);
  assert.equal(app.render().button('核对后加入名单'),undefined);
  app.render().field('密钥').onFocus();
  app.render().field('密钥').onChangeText('replacement');
  assert.equal(app.render().field('密钥').value, 'replacement');
  app.render().field('密钥').onBlur();
  assert.equal(app.render().field('密钥').value, '');
  assert.equal(app.render().field('密钥').placeholder, '•'.repeat('replacement'.length));
  assert.equal(app.calls.length, 1);
  const { onPress, disabled } = app.render().button('保存');
  assert.equal(disabled, false);
  onPress(); onPress();
  assert.equal(app.calls.length, 2);
  assert.equal(app.calls[1].method, 'save-host-connection');
  assert.deepEqual(app.calls[1].args, [{ instanceId: 'A', id: 'feishu', revision: 3, enabled: true, values: {appSecret:'replacement'}, allowedSenders: [] }]);
  app.calls[1].resolve(snapshot({ ...channel, allowedSenders: ['user-1'], revision: 4 }));
  await flush();
  assert.ok(app.render().text.includes('已保存'));
  app.render().field('密钥').onChangeText('unsubmitted');
  app.render().button('刷新').onPress();
  app.calls[2].resolve(snapshot({ ...channel, revision: 5 }));
  await flush();
  assert.ok(app.render().button('保存').disabled);
  assert.equal(app.render().field('密钥').value, '');
  app.render().button('重新载入').onPress();
  assert.equal(app.render().field('密钥').value, '');
  app.render().button('刷新').onPress();
  app.calls[3].reject({ status: 403, message: 'do-not-show' });
  await flush();
  assert.equal(app.render().field('密钥'), undefined);
  assert.ok(!app.render().text.includes('do-not-show'));
});

test('QR login: explicit replacement, foreground-only poll, transient PIN, cancel and ignore late reply', async () => {
  const app = mount();
  const weixin = { ...channel, id: 'weixin', enabled: false, status: 'disabled', configuredSecrets: ['botToken'],
    values: {}, fields: [{ key: 'botToken', secret: true, required: true, label: 'Token' }] };
  app.render();
  app.calls[0].resolve(snapshot(weixin));
  await flush();
  app.render().button('重新扫码').onPress();
  assert.equal(app.calls.length, 1);
  app.render().button('确认更换并扫码').onPress();
  assert.equal(app.calls[1].method, 'begin-weixin-login');
  assert.deepEqual(app.calls[1].args, [{ instanceId: 'A', revision: 3 }]);
  app.calls[1].resolve(snapshot({ ...weixin, login: { loginId: 'session-1', state: 'pending', qrContent: 'opaque-test-data' } }));
  await flush();
  assert.ok(app.render().field('微信登录二维码'));
  assert.ok(!app.render().text.includes('opaque-test-data'));
  const poll = () => [...app.timers].find(([, ms]) => ms === 3000)?.[0];
  assert.ok(poll());
  app.setState('background');
  assert.ok(!app.render().field('微信登录二维码'));
  assert.ok(!poll());
  app.setState('active');
  app.render();
  poll()();
  app.calls[2].resolve(snapshot({ ...weixin, login: { loginId: 'session-1', challengeId: 'round-1', state: 'pin_required' } }));
  await flush();
  const pin = app.render().field('微信验证码');
  assert.ok(!poll());
  assert.equal(pin.secureTextEntry, undefined);
  pin.onChangeText('0x');
  assert.equal(app.render().button('提交验证码').disabled, true);
  pin.onChangeText('00023');
  app.render().button('提交验证码').onPress();
  assert.equal(app.calls[3].method, 'submit-weixin-login-pin');
  assert.deepEqual(app.calls[3].args, [{ instanceId: 'A', revision: 3, loginId: 'session-1', challengeId: 'round-1', pin: '00023' }]);
  assert.equal(app.render().field('微信验证码').value, '');
  app.calls[3].resolve(snapshot({ ...weixin, login: { loginId: 'session-1', state: 'scanned' } }));
  await flush();
  app.render().button('取消登录').onPress();
  assert.equal(app.calls[4].method, 'cancel-weixin-login');
  assert.deepEqual(app.calls[4].args, [{ instanceId: 'A', revision: 3, loginId: 'session-1' }]);
  app.close();
  assert.equal(app.timers.size, 0);
  app.calls[4].resolve(snapshot(weixin));
  await flush();
});

test('expired QR data is never displayed or polled, and transport failures do not echo secrets', async () => {
  const app = mount();
  app.render();
  app.calls[0].resolve(snapshot({ ...channel, id: 'weixin', enabled: false,
    login: { loginId: 'session-1', state: 'pending', qrContent: 'private', expiresAt: 1 } }));
  await flush();
  assert.ok(!app.render().field('微信登录二维码'));
  assert.ok(![...app.timers.values()].includes(3000));
  app.render().button('取消登录').onPress();
  app.calls[1].reject(new Error('private-token'));
  await flush();
  assert.ok(app.render().text.includes('未确认操作结果'));
  assert.ok(!app.render().text.includes('private-token'));
  app.close();
});

test('a new PIN challenge resets the previous input; missing challenge never permits submission', async () => {
  const app = mount();
  const challenge = (loginId, challengeId) => snapshot({ ...channel, id: 'weixin', enabled: false,
    login: { state: 'pin_required', loginId, challengeId } });
  app.render();
  app.calls[0].resolve(challenge('flow-1', 'round-1'));
  await flush();
  for (const next of [challenge('flow-1', 'round-2'), challenge('flow-2', 'round-2')]) {
    app.render().field('微信验证码').onChangeText('0012');
    app.render().button('刷新').onPress();
    app.calls.at(-1).resolve(next);
    await flush();
    assert.equal(app.render().field('微信验证码').value, '');
  }
  app.render().button('刷新').onPress();
  app.calls.at(-1).resolve(challenge('flow-2'));
  await flush();
  assert.equal(app.render().button('提交验证码'), undefined);
  assert.ok(app.render().button('取消登录'));
  app.close();
});

test('channel event keeps unsaved fields, quick link binds only displayed sender and polling mode saves sparse edits', async () => {
  const app = mount({ connectionRevision: 1 });
  const modern = { ...channel, historyCount: 4, autoWake: true, ownerSenderId: '' };
  app.render();
  app.calls[0].resolve(snapshot(modern));
  await flush();
  app.render().field('密钥').onChangeText('not-saved');
  app.props.connectionRevision = 2;
  app.render();
  const tick = delay => [...app.timers].find(([, n]) => n === delay)?.[0];
  tick(180)();
  app.calls[1].resolve(snapshot({ ...modern, lastSenderId: 'second', lastSenderDirect: true }));
  await flush();
  app.render().field('密钥').onFocus();
  assert.equal(app.render().field('密钥').value, 'not-saved');
  app.setState('background');
  assert.equal(app.render().field('密钥').value, '');
  assert.equal(app.timers.size, 0);
  app.setState('active');
  assert.equal(app.render().button('确认是本人，接入主会话').disabled, true);
  app.render().button('取消').onPress();
  const bind = app.render().button('确认是本人，接入主会话');
  assert.equal(bind.disabled, false);
  tick(12000)();
  bind.onPress();
  bind.onPress();
  assert.equal(app.calls.length, 4);
  assert.deepEqual(app.calls[3].args, [{ id: 'feishu', instanceId: 'A', revision: 3, enabled: true,
    values: {}, ownerSenderId: 'second', allowedSenders: ['second'] }]);
  const approved = { ...modern, lastSenderId: 'second', lastSenderDirect: true, revision: 4, ownerSenderId: 'second', allowedSenders: ['second'] };
  app.calls[3].resolve(snapshot(approved));
  await flush();
  app.calls[2].resolve(snapshot(modern));
  await flush();
  assert.ok(app.render().button('解除绑定'));
  app.render().field('收到消息立即唤醒 MiBo').onValueChange(false);
  app.render().button('保存').onPress();
  assert.deepEqual(app.calls[4].args, [{ id: 'feishu', instanceId: 'A', revision: 4, enabled: true,
    autoWake: false, allowedSenders: ['second'], values: {} }]);
  app.calls[4].resolve(snapshot({ ...approved, revision: 5, autoWake: false }));
  await flush();
  assert.ok(app.render().text.includes('每分钟检查一次'));
  app.setState('background');
  app.render();
  assert.equal(app.timers.size, 0);
  app.close();
});

test('assistant shortcuts are local navigation only; clearing host archive requires confirmation and a pinned target', async () => {
  for (const id of ['unlisted', 'feishu?all=1', 'feishu/clear/true']) {
    assert.equal(connections.connectionTarget('[open](mibo://connections/' + id + ')'), undefined);
  }
  const target = connections.connectionTarget('private text [clear](mibo://connections/feishu/clear)');
  assert.deepEqual(target, { id: 'feishu', clear: true });
  const app = mount({ target });
  app.render();
  const modern = { ...channel, autoWake: true, historyCount: 4 };
  app.calls[0].resolve(snapshot(modern));
  await flush();
  app.render().button('保留记录').onPress();
  assert.equal(app.calls.length, 1);
  app.render().button('清除记录').onPress();
  assert.equal(app.calls.length, 1);
  app.render().button('确认清除').onPress();
  assert.equal(app.calls[1].method, 'clear-host-connection-history');
  assert.deepEqual(app.calls[1].args, [{ id: 'feishu', instanceId: 'A', revision: 3, confirmed: true }]);
  app.calls[1].resolve(snapshot({ ...modern, historyCount: 0 }));
  await flush();
  assert.ok(app.render().button('清除记录').disabled);
  app.close();
});

test('QQ group settings stay scoped to the selected group across incoming notifications and never bind a member', async () => {
  const app = mount();
  const group = { groupId: 'first', duties: '原有职责' };
  const qq = { ...channel, id: 'qq', name: 'QQ', lastSenderDirect: false, autoWake: true,
    groupChat: { lastGroupId: 'second', knownGroupIds: ['second', 'first'], groups: [group] } };
  app.render();
  app.calls[0].resolve(snapshot(qq)); await flush();
  assert.ok(app.render().text.includes('群聊不读取私人记忆'));
  assert.equal(app.render().button('这是我的账号，接入主会话'), undefined);
  app.render().field('群聊职责').onChangeText('  新成员答疑  ');
  app.render().button('温柔').onPress();
  app.render().button('刷新').onPress();
  const next = { ...qq, groupChat: { ...qq.groupChat, lastGroupId: 'third', knownGroupIds: ['third', 'second', 'first'] } };
  app.calls[1].resolve(snapshot(next)); await flush();
  assert.equal(app.render().field('群聊职责').value, '  新成员答疑  ');
  app.render().button('切换群聊').onPress();
  app.render().field('first').onPress();
  assert.equal(app.render().field('群聊职责').value, '原有职责');
  app.render().button('保存').onPress();
  const groups = [group, { groupId: 'second', duties: '新成员答疑', style: 'gentle' }];
  assert.deepEqual(app.calls[2].args, [{ instanceId: 'A', id: 'qq', revision: 3, enabled: true, autoWake: true, values: {},
    allowedSenders: [], groupChat: { groups } }]);
  app.calls[2].resolve(snapshot({ ...next, revision: 4, groupChat: { ...next.groupChat, groups } })); await flush();
  assert.ok(app.render().text.includes('已保存'));
  app.render().button('本群恢复为通用设置').onPress();
  app.render().button('保存').onPress();
  assert.deepEqual(app.calls[3].args[0].groupChat, { groups: [groups[1]] });
  app.calls[3].resolve(snapshot({ ...next, revision: 5, groupChat: { ...next.groupChat, groups } })); await flush();
  assert.ok(app.render().text.includes('未确认操作结果'));
  app.close();
});

test('group display names render in the selector without changing saved group IDs; unnamed groups keep their IDs', async () => {
  const app = mount();
  const qq = { ...channel, id: 'qq', name: 'QQ', autoWake: true, groupChat: {
    lastGroupId: 'qq-2', knownGroupIds: ['qq-2', 'qq-1', 'unknown-name', 'duplicate'], groups: [],
    groupNames: { 'qq-2': '桌面验收群', 'qq-1': '产品反馈群', duplicate: '产品反馈群', 'not-known': '不能出现' },
  } };
  app.render();
  app.calls[0].resolve(snapshot(qq)); await flush();
  assert.match(app.render().text, /最近收到\s+·\s+桌面验收群/);
  app.render().button('切换群聊').onPress();
  assert.ok(app.render().field('unknown-name'));
  assert.ok(app.render().field('产品反馈群 · duplicate'));
  assert.equal(app.render().field('不能出现'), undefined);
  app.render().field('产品反馈群 · qq-1').onPress();
  assert.match(app.render().text, /当前群聊\s+·\s+产品反馈群 · qq-1/);
  app.render().field('群聊职责').onChangeText('记录产品问题');
  app.render().button('保存').onPress();
  assert.deepEqual(app.calls[1].args[0].groupChat, { groups: [{ groupId: 'qq-1', duties: '记录产品问题' }] });
  app.close();
});
test('invalid optional name metadata falls back without blocking valid group settings', () => {
  const row = { ...channel, id: 'qq', groupChat: {
    knownGroupIds: ['id'], groups: [],
  } };
  for (const invalid of ['\u202e看起来是别的群', 'a'.repeat(65), ' ']) {
    const result = readConnections(snapshot({ ...row, groupChat: { ...row.groupChat, groupNames: { id: invalid } } }), 'A');
    assert.deepEqual(result.channels[0].groupChat.knownGroupIds, ['id']);
    assert.equal(result.channels[0].groupChat.groupNames, undefined);
  }
  const result = readConnections(snapshot({ ...row, groupChat: { ...row.groupChat, groupNames: {
    id: '  ' + '😀'.repeat(64) + '  ', 'not-known': '外群',
  } } }), 'A');
  assert.deepEqual(result.channels[0].groupChat.groupNames, { id: '😀'.repeat(64) });
});

test('QQ verifies only by private code; refresh, expiry, disconnect and owner events never expose manual binding', async () => {
  const qq = { ...channel, id: 'qq', name: 'QQ', autoWake: true, groupMentionsOpen: true,
    pairingSenderId: 'private-candidate', lastSenderDirect: true, lastSenderId: 'different-person' };
  const active = { code: '013742', expiresAt: Date.now() + 59000 };
  const app = mount();
  app.render();
  app.calls[0].resolve(snapshot({ ...qq, qqPairing: active })); await flush();
  assert.match(app.render().text, /013742/);
  assert.match(app.render().text, /本人 QQ 私聊机器人/);
  assert.equal(app.render().button('确认是本人，接入主会话'), undefined);
  assert.equal(app.render().field('允许的发送者 ID'), undefined);
  assert.doesNotMatch(app.render().text, /private-candidate|different-person/);
  const expiry = [...app.timers].find(([, ms]) => ms > 55000 && ms <= 59000);
  assert.ok(expiry);
  expiry[0]();
  assert.doesNotMatch(app.render().text, /013742/);
  app.render().button('刷新验证码').onPress();
  assert.equal(app.calls[1].method, 'host-connections');
  app.calls[1].resolve(snapshot({ ...qq, qqPairing: { code: '502461', expiresAt: active.expiresAt + 59000 } })); await flush();
  assert.match(app.render().text, /502461/);
  app.props.connectionRevision = 2;
  app.render();
  const event = [...app.timers].find(([, ms]) => ms === 180);
  assert.ok(event);
  event[0]();
  app.calls[2].resolve(snapshot({ ...qq, revision: 4, ownerSenderId: 'owner', qqPairing: active })); await flush();
  assert.match(app.render().text, /已绑定本人 QQ/);
  assert.doesNotMatch(app.render().text, /013742|502461/);
  assert.equal(app.render().button('解除绑定'), undefined);
  assert.equal(app.render().button('刷新验证码'), undefined);
  for (const status of ['disabled', 'connecting', 'error']) {
    app.render().button('刷新').onPress();
    app.calls.at(-1).resolve(snapshot({ ...qq, status, qqPairing: active })); await flush();
    assert.doesNotMatch(app.render().text, /013742|私聊机器人，发送此验证码/);
    assert.equal(app.render().button('刷新验证码'), undefined);
  }
  assert.ok(app.calls.every(call => call.method === 'host-connections'));
  app.close();
});

test('QQ pairing fields are read-only, six ASCII digits, scoped to a connected unbound QQ channel', () => {
  const pair = { code: '009102', expiresAt: Date.now() + 50000 };
  const qq = { ...channel, id: 'qq', autoWake: true, qqPairing: pair };
  const get = row => readConnections(snapshot(row), 'A').channels[0];
  assert.deepEqual(get(qq).qqPairing, pair);
  assert.equal(channelPatch('A', get(qq), editChannel(get(qq))).patch.qqPairing, undefined);
  for (const override of [{ enabled: false }, { ownerSenderId: 'me' }, { id: 'weixin' },
    { qqPairing: { ...pair, code: '12345' } }, { qqPairing: { ...pair, code: '１２３４５６' } }]) {
    assert.equal(get({ ...qq, ...override }).qqPairing, undefined);
  }
});

test('bound channel ignores a legacy owner address on load and never sends it when saving', async () => {
  const app = mount();
  const dm = { ...channel, autoWake: true, lastSenderDirect: true, allowedSenders: ['me'], ownerSenderId: 'me', ownerAddress: '旧平台称呼' };
  assert.equal('ownerAddress' in readConnections(snapshot(dm), 'A').channels[0], false);
  app.render();
  app.calls[0].resolve(snapshot(dm)); await flush();
  assert.equal(app.render().field('本人私聊称呼'), undefined);
  assert.ok(!app.render().text.includes(dm.ownerAddress));
  app.render().field('收到消息立即唤醒 MiBo').onValueChange(false);
  app.render().button('保存').onPress();
  assert.deepEqual(app.calls[1].args, [{ instanceId: 'A', id: 'feishu', revision: 3, enabled: true, autoWake: false,
    values: {}, allowedSenders: ['me'] }]);
  app.calls[1].resolve(snapshot({ ...dm, revision: 4, autoWake: false })); await flush();
  assert.ok(app.render().text.includes('已保存'));
  assert.ok(app.render().button('解除绑定'));
  app.close();
});

const defaults = { revision: 9, duties: '仅公开答疑', mode: 'short', ttlMinutes: 30, maxRounds: 20, maxChars: 16000 };
const publicGroup = 'cid:/+ABC==';
const groupRow = { ...channel, autoWake: true, lastSenderDirect: false, groupChat: { knownGroupIds: [publicGroup, 'other'], groups: [] } };
const modern = { ...snapshot(groupRow), groupDefaults: defaults };
test('shared group settings edit only duty and style, preserve legacy policy on save and reject stale edits', async () => {
  const app = mount();
  app.render();
  app.calls[0].resolve(modern); await flush();
  app.render().field('密钥').onChangeText('pending');
  app.render().field('通用群聊职责').onChangeText('  采集问题  ');
  for (const field of ['无新对话（分钟）', '收到的消息数', '消息与回复总字数']) {
    assert.equal(app.render().field('通用' + field), undefined);
  }
  assert.equal(app.render().button('长期 · 自动压缩'), undefined);
  assert.equal(app.render().button('短期 · 自动重置'), undefined);
  app.render().button('保存通用设置').onPress();
  const { revision, ...policy } = { ...defaults, duties: '采集问题' };
  assert.deepEqual(app.calls[1].args, [{ id: 'group-defaults', instanceId: 'A', revision: 9, groupDefaults: policy }]);
  app.calls[1].resolve({ ...modern, groupDefaults: { ...policy, revision: 10 } }); await flush();
  app.render().field('密钥').onFocus();
  assert.equal(app.render().field('密钥').value, 'pending');
  app.render().field('密钥').onBlur();
  app.render().field('通用群聊职责').onChangeText('草稿');
  app.render().button('刷新').onPress();
  app.calls[2].resolve({ ...modern, groupDefaults: { ...defaults, revision: 11 } }); await flush();
  assert.equal(app.render().button('保存通用设置').disabled, true);
  assert.equal(app.render().field('通用群聊职责').value, '草稿');
  app.render().button('重新载入通用设置').onPress();
  assert.equal(app.render().field('通用群聊职责').value, defaults.duties);
  app.close();
});
test('supported platforms keep current group settings editable when host omits legacy retention fields', async () => {
  const currentDefaults = { revision: 9, duties: '仅公开答疑' };
  for (const id of ['qq', 'feishu', 'lark', 'wecom', 'dingtalk']) {
    const row = { ...groupRow, id };
    const app = mount();
    app.render();
    app.calls[0].resolve({ ...snapshot(row), groupDefaults: currentDefaults }); await flush();
    assert.equal(app.render().button('这是我的账号，接入主会话'), undefined);
    assert.equal(app.render().field('群聊职责').placeholder, currentDefaults.duties);
    assert.equal(app.render().field('无新对话（分钟）'), undefined);
    assert.equal(app.render().field('消息与回复总字数'), undefined);
    app.render().field('群聊职责').onChangeText('本群问题');
    app.render().button('保存').onPress();
    const groups = [{ groupId: publicGroup, duties: '本群问题' }];
    assert.equal(app.calls[1].args[0].id, id);
    assert.deepEqual(app.calls[1].args[0].allowedSenders, []);
    assert.deepEqual(JSON.parse(JSON.stringify(app.calls[1].args[0].groupChat)), { groups });
    app.calls[1].resolve({ ...snapshot({ ...row, revision: 4, groupChat: { ...row.groupChat, groups } }), groupDefaults: currentDefaults });
    await flush();
    assert.ok(app.render().text.includes('已保存'));
    app.render().field('通用群聊职责').onChangeText('通用问题');
    app.render().button('保存通用设置').onPress();
    assert.deepEqual(app.calls[2].args[0].groupDefaults, { duties: '通用问题' });
    app.close();
  }
});
test('restoring group profile preserves legacy retention on old hosts and accepts stripped settings on the updated host', async () => {
  for (const removeLegacyOnSave of [false, true]) {
    const groupChat = { ...groupRow.groupChat, groups: [{ groupId: publicGroup, duties: '旧职责', ttlMinutes: 0 }] };
    const row = { ...groupRow, groupChat };
    const app = mount();
    app.render();
    app.calls[0].resolve({ ...snapshot(row), groupDefaults: defaults }); await flush();
    app.render().button('本群恢复为通用设置').onPress();
    app.render().button('保存').onPress();
    const groups = [{ groupId: publicGroup, duties: '', ttlMinutes: 0 }];
    assert.deepEqual(JSON.parse(JSON.stringify(app.calls[1].args[0].groupChat)), { groups });
    app.calls[1].resolve({ ...snapshot({ ...row, revision: 4, groupChat: {
      ...groupChat, groups: removeLegacyOnSave ? [] : groups,
    } }), groupDefaults: defaults });
    await flush();
    assert.ok(app.render().text.includes('已保存'));
    assert.equal(app.render().button('本群恢复为通用设置'), undefined);
    app.close();
  }
});
test('group reception controls require host capabilities and reply control requires ordinary reception', async () => {
  for (const [id, capabilities, receives] of [
    ['qq', undefined, false],
    ['qq', { modelReply: true }, false],
    ['qq', { receiveAll: true }, true],
    ['weixin', { receiveAll: true, modelReply: true }, false],
  ]) {
    const row = { ...groupRow, id, groupChat: { ...groupRow.groupChat, capabilities } };
    const app = mount();
    app.render();
    app.calls[0].resolve(snapshot(row)); await flush();
    const receive = app.render().field('接收普通群消息');
    assert.equal(!!receive, receives);
    if (receives) {
      assert.equal(receive.value, false);
      assert.match(app.render().text, /QQ 群管理.*获取群内全部消息/);
      receive.onValueChange(true);
      assert.equal(app.render().field('接收普通群消息').value, true);
    }
    assert.equal(app.render().field('让 MiBo 判断是否接话'), undefined);
    app.close();
  }
});

test('non-default group reception and reply modes save only for the selected group', async () => {
  const other = { groupId: 'other', duties: '别的群', receiveMode: 'all', replyMode: 'mentions' };
  const row = { ...groupRow, id: 'qq', groupChat: {
    ...groupRow.groupChat, groups: [other], capabilities: { receiveAll: true, modelReply: true },
  } };
  const app = mount();
  app.render();
  app.calls[0].resolve(snapshot(row)); await flush();
  app.render().field('接收普通群消息').onValueChange(true);
  assert.equal(app.render().field('让 MiBo 判断是否接话').value, false);
  app.render().field('让 MiBo 判断是否接话').onValueChange(true);
  app.render().button('保存').onPress();
  const selected = { groupId: publicGroup, duties: '', receiveMode: 'all', replyMode: 'model' };
  assert.deepEqual(app.calls[1].args[0].groupChat, { groups: [other, selected] });
  assert.equal('groupForwarding' in app.calls[1].args[0], false);
  const acknowledged = { ...row, revision: 4, groupChat: { ...row.groupChat, groups: [other, selected] } };
  app.calls[1].resolve(snapshot(acknowledged)); await flush();
  assert.ok(app.render().text.includes('已保存'));
  app.render().field('接收普通群消息').onValueChange(false);
  assert.equal(app.render().field('让 MiBo 判断是否接话'), undefined);
  app.render().field('接收普通群消息').onValueChange(true);
  assert.equal(app.render().field('让 MiBo 判断是否接话').value, false);
  app.render().field('接收普通群消息').onValueChange(false);
  app.render().button('保存').onPress();
  assert.deepEqual(app.calls[2].args[0].groupChat, { groups: [other, { ...selected, receiveMode: 'mentions', replyMode: 'mentions' }] });
  // The host's default can be represented by an absent row or explicit modes.
  app.calls[2].resolve(snapshot({ ...acknowledged, revision: 5, groupChat: { ...acknowledged.groupChat, groups: [other] } }));
  await flush();
  assert.ok(app.render().text.includes('已保存'));
  assert.equal(app.render().field('接收普通群消息').value, false);
  app.close();
});

test('group reception patches refuse unsupported mode changes and reject stale or mismatched mode receipts', () => {
  const row = { ...groupRow, id: 'qq' };
  const receive = { groupId: publicGroup, duties: '', receiveMode: 'all' };
  const draft = { ...editChannel(row), groups: [receive] };
  assert.ok(channelPatch('A', row, draft).error);
  const capable = { ...row, groupChat: { ...row.groupChat, capabilities: { receiveAll: true } } };
  assert.ok(channelPatch('A', capable, { ...draft, groups: [{ ...receive, replyMode: 'model' }] }).error);
  const { patch } = channelPatch('A', capable, draft);
  assert.equal(readConnections(snapshot(capable), 'A', patch), undefined);
  assert.equal(readConnections(snapshot({ ...capable, revision: 4 }), 'A', patch), undefined);
  assert.ok(readConnections(snapshot({ ...capable, revision: 4, groupChat: { ...capable.groupChat, groups: [receive] } }), 'A', patch));
});

test('forwarding is opt-in per group-capable platform, editable before first @, with no blank rules or unrelated overrides', async () => {
  for (const raw of [groupRow, { ...channel, id: 'weixin', groupForwarding: { enabled: false, rules: [] } }]) {
    const app = mount();
    app.render();
    app.calls[0].resolve(snapshot(raw)); await flush();
    assert.equal(app.render().toggle('转发到主会话'), undefined);
    app.close();
  }
  const row = { ...groupRow, id: 'qq', groupChat: { knownGroupIds: [], groups: [] }, groupForwarding: { enabled: false, rules: [] } };
  const app = mount();
  app.render();
  app.calls[0].resolve(snapshot(row)); await flush();
  assert.equal(app.render().button('添加规则'), undefined);
  app.render().toggle('转发到主会话').onValueChange(true);
  assert.match(app.render().text, /以下列表中添加的内容会由模型识别后判断是否转发到主会话/);
  for (const [i, rule] of ['移除这条', '  软件反馈  ', '   ', '合作意向'].entries()) {
    app.render().button('添加规则').onPress();
    app.render().field('转发规则 ' + (i + 1)).onChangeText(rule);
  }
  app.render().button('删除').onPress();
  assert.equal(app.render().field('转发规则 1').value, '  软件反馈  ');
  app.render().toggle('转发到主会话').onValueChange(false);
  assert.equal(app.render().field('转发规则 1'), undefined);
  app.render().toggle('转发到主会话').onValueChange(true);
  assert.equal(app.render().field('转发规则 3').value, '合作意向');
  assert.equal(app.calls.length, 1);
  app.render().button('保存').onPress();
  const groupForwarding = { enabled: true, rules: ['软件反馈', '合作意向'] };
  assert.deepEqual(app.calls[1].args, [{ instanceId: 'A', id: 'qq', revision: 3, enabled: true, autoWake: true,
    values: {}, allowedSenders: [], groupForwarding }]);
  assert.equal(app.render().toggle('转发到主会话').disabled, true);
  app.calls[1].resolve(snapshot({ ...row, revision: 4, groupForwarding })); await flush();
  assert.match(app.render().text, /已保存/);
  assert.equal(app.render().field('转发规则 2').value, '合作意向');
  app.render().toggle('转发到主会话').onValueChange(false);
  app.render().button('保存').onPress();
  assert.deepEqual(app.calls[2].args[0].groupForwarding, { ...groupForwarding, enabled: false });
  app.calls[2].resolve(snapshot({ ...row, revision: 5, groupForwarding })); await flush();
  assert.match(app.render().text, /未确认操作结果/);
  app.close();
});

test('forwarding receipt, empty list, sparse saves, account replacement and input limits', () => {
  const row = { ...groupRow, groupForwarding: { enabled: false, rules: [] } };
  const update = (rules, other = {}) => channelPatch('A', row, { ...editChannel(row),
    groupForwarding: { enabled: true, rules }, ...other });
  assert.deepEqual(update(['  ']).patch.groupForwarding, { enabled: true, rules: [] });
  assert.equal(update(Array(20).fill('a'.repeat(500))).changed, true);
  for (const rules of [Array(21).fill('a'), ['a'.repeat(501)], ['a\u0000b']]) assert.ok(update(rules).error);
  assert.ok(update(['a'], { values: { appId: 'replacement' } }).error);
  assert.ok(update(['a'], { revision: 2 }).error);
  assert.equal(channelPatch('A', row, { ...editChannel(row), autoWake: false }).patch.groupForwarding, undefined);
  const saved = update(['a', 'b']).patch;
  const after = { ...row, revision: 4, groupForwarding: saved.groupForwarding };
  assert.ok(readConnections(snapshot(after), 'A', saved));
  for (const groupForwarding of [undefined, { enabled: true, rules: ['b', 'a'] }, { enabled: true, rules: ['a'] }])
    assert.equal(readConnections(snapshot({ ...after, groupForwarding }), 'A', saved), undefined);
});

test('resetting a selected group is supported-host only, requires confirmation and matches a scoped receipt', async () => {
  const app = mount();
  app.render();
  app.calls[0].resolve(snapshot(groupRow)); await flush();
  assert.equal(app.render().button('重置本群会话'), undefined);
  app.render().button('刷新').onPress();
  app.calls[1].resolve(modern); await flush();
  app.render().button('重置本群会话').onPress();
  assert.equal(app.calls.length, 2);
  assert.match(app.render().text, /会话记录和摘要，无法撤销。不影响平台原始消息、本群设置、文档、反馈或其他群/);
  app.render().button('取消').onPress();
  assert.equal(app.calls.length, 2);
  app.render().button('重置本群会话').onPress();
  app.render().button('切换群聊').onPress();
  app.render().field('other').onPress();
  assert.equal(app.render().button('确认重置'), undefined);
  app.render().button('重置本群会话').onPress();
  app.render().button('确认重置').onPress();
  assert.deepEqual(app.calls[2].args, [{ id: 'feishu', instanceId: 'A', revision: 3, groupId: 'other', confirmed: true }]);
  app.calls[2].resolve({ ...modern, resetGroup: { id: 'feishu', groupId: publicGroup } }); await flush();
  assert.ok(app.render().text.includes('未确认操作结果'));
  app.render().button('重置本群会话').onPress();
  app.render().button('确认重置').onPress();
  app.calls[3].resolve({ ...modern, resetGroup: { id: 'feishu', groupId: 'other' } }); await flush();
  assert.ok(app.render().text.includes('已重置本群会话'));
  app.close();
});

test('mobile uses the paired host config for maintenance and chat RPC for character profiles', async () => {
  const calls = [], exports = {};
  const source = readFileSync(new URL('../src/mibo/link.ts', import.meta.url), 'utf8');
  const js = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
  const native = {request:async (...args)=>{ calls.push(args); return {status:200,body:'{"result":{"ok":true}}'}; }};
  vm.runInNewContext(js, {exports,require:id=>id==='./interaction'?interaction:id==='../../modules/mibo-link'?{__esModule:true,default:native}:{singleFlight:()=>new Map()}});
  const link=new exports.MiBoLink({url:'https://owner',credential:'paired',fingerprint:'pin'});
  await link.rpc('background-personalization');
  await link.rpc('background-personalization',[true]);
  await link.rpc('persona-settings');
  assert.ok(calls.every(([,method,headers])=>method==='POST'&&headers.authorization==='Bearer paired'));
  assert.deepEqual(calls.map(([url,,,body,pin])=>[url,JSON.parse(body),pin]),[
    ['https://owner/config',{},'pin'],
    ['https://owner/config',{capabilities:{'memory-maintenance':true}},'pin'],
    ['https://owner/chat',{method:'persona-settings',args:[]},'pin'],
  ]);
});

test('platform chat display accepts only a matching host and confirmed display revision; absent on old hosts',()=>{
 const data={...snapshot(channel),platformChatDisplay:{enabled:false,revision:0}};
 const save={id:'chat-display',instanceId:'A',revision:0,enabled:true};
 assert.equal(readConnections(snapshot(channel),'A').platformChatDisplay,undefined);
 assert.equal(readConnections(data,'A').platformChatDisplay.enabled,false);
 assert.equal(readConnections(data,'A',save),undefined);
 assert.equal(readConnections({...data,platformChatDisplay:{enabled:false,revision:1}},'A',save),undefined);
 const next={...data,platformChatDisplay:{enabled:true,revision:1}};
 assert.equal(readConnections(next,'B',save),undefined);
 assert.deepEqual(readConnections(next,'A',save).platformChatDisplay,next.platformChatDisplay);
});

test('connection screen footer toggles platform display without changing channel drafts',async()=>{
 const app=mount();
 const state=enabled=>({...snapshot(channel),platformChatDisplay:{enabled,revision:Number(enabled)}});
 app.render(); app.calls[0].resolve(state(false));await flush();
 const label='在聊天中显示平台消息';
 const toggle=app.render().field(label);
 assert.equal(toggle.value,false);
 toggle.onValueChange(true);
 assert.deepEqual(app.calls.at(-1).args,[{id:'chat-display',instanceId:'A',revision:0,enabled:true}]);
 app.calls.at(-1).resolve(state(true));await flush();
 assert.equal(app.render().field(label).value,true);
 app.close();
});
