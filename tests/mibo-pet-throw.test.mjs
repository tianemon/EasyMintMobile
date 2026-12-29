import * as portrait from '../src/mibo/portrait.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import * as pet from '../src/mibo/pet-throw.ts';
import * as delivery from '../src/mibo/delivery-card.ts';

const uuid = i => 'a4284bcd-ff81-4193-bc51-' + String(i).padStart(12, '0');
const event = { channel: pet.PET_THROW, value: {
  id: uuid(1), fileId: uuid(2), instanceId: uuid(3), generation: uuid(4), subscriptionId: uuid(5),
} };
const { fileId, instanceId, generation, subscriptionId } = event.value;
const flush = () => new Promise(resolve => setImmediate(resolve));

test('throw must be ephemeral, scoped to this live subscription, valid and never a replay', () => {
  const received = [];
  const accept = pet.throwReceiver(instanceId, generation, subscriptionId, id => received.push(id));
  for (const key of ['fileId', 'id', 'generation', 'instanceId', 'subscriptionId'])
    accept({ ...event, value: { ...event.value, [key]: 'invalid' } });
  for (const frame of [null, [], {}, event.value, { ...event, channel: 'mintbot:changed' }, { ...event, id: 1 }])
    accept(frame);
  assert.deepEqual(received, []);
  accept(event);
  accept(event);
  assert.deepEqual(received, [fileId]);
  assert.ok(pet.validGeneration('initial'));
  assert.ok(!pet.validGeneration(''));
});

test('only fully visible cards in window coordinates are valid landing sites', () => {
  const stage = { x: 24, y: 100, width: 390, height: 640 };
  const card = { x: 46, y: 110, width: 160, height: 48 };
  for (const change of [{ y: 99 }, { y: 693 }, { x: 23 }, { x: 255 }, { width: 0 }, { height: NaN }])
    assert.equal(pet.landingBox(stage, { ...card, ...change }), undefined);
  assert.equal(pet.landingBox({ ...stage, height: 96 }, card), undefined);
  assert.deepEqual(pet.landingBox(stage, card), { x: 22, y: 10, width: 160, height: 48 });
  for (const x of [0, 115, 230]) for (const y of [0, 120, 592]) {
    const local = { ...card, x, y };
    const motion = pet.catchMotion(stage, local);
    assert.deepEqual(motion, pet.catchMotion(stage, local));
    for (const track of Object.values(motion)) {
      assert.equal(track.length, motion.times.length);
      assert.ok(track.every(Number.isFinite));
    }
    assert.ok(motion.paperY[0] < -24);
    assert.ok(motion.bodyX.every(v => v >= 48 && v <= stage.width - 48));
    assert.ok(motion.bodyY.every(v => v >= 52 && v <= stage.height - 52));
    const catchIndex = motion.times.indexOf(.32);
    assert.equal(motion.bodyX[catchIndex], motion.paperX[catchIndex]);
    assert.ok(Math.abs(motion.bodyY[catchIndex] - motion.paperY[catchIndex]) < 5);
    assert.equal(motion.paperX.at(-1), x + 80);
    assert.equal(motion.paperY.at(-1), y + 24);
    assert.equal(motion.paperScale.at(-1), 0);
  }
});

const jsx = (type, props) => ({ type, props });
function load(path, modules, globals = {}) {
  const code = ts.transpileModule(readFileSync(new URL('../src/' + path, import.meta.url), 'utf8'), {
    compilerOptions: { jsx: ts.JsxEmit.ReactJSX, module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(code, {
    exports, require: name => modules[name] ?? {}, setTimeout, clearTimeout, ...globals,
  });
  return exports;
}

test('actual event client isolates throw frames from cursor, reconnect, history and stale subscribers', async () => {
  const handlers = {}, subscriptions = [], urls = [], ordinary = [], caught = [];
  const native = {
    connect: async url => { urls.push(url); },
    addListener: (name, listener) => { handlers[name] = listener; return { remove: () => delete handlers[name] }; },
    subscribePetThrows: async (...ids) => { subscriptions.push(ids); return true; },
    close() {},
  };
  const { MiBoLink } = load('mibo/link.ts', {
    './pet-throw': pet, './delivery-card': delivery, '../../modules/mibo-link': { __esModule: true, default: native },
  });
  const link = new MiBoLink({ instanceId, url: 'https://host.invalid', credential: 'mock' });
  const stop = link.subscribeEvents({ onState() {}, onEvent: e => ordinary.push(e.id), onFailure: assert.fail });
  const emit = payload => handlers.onMessage({ data: JSON.stringify(payload) });
  await flush();
  emit(event);
  assert.equal(caught.length, 0);
  const first = link.watchThrows(generation, subscriptionId, id => caught.push(id));
  emit({ id: 2, channel: 'mintbot:changed' });
  emit({ ...event, id: 9000 });
  emit(event);
  emit(event);
  emit({ id: 3, channel: 'mintbot:changed' });
  assert.deepEqual(ordinary, [2, 3]);
  assert.deepEqual(caught, [fileId]);
  link.retryNow();
  await flush();
  assert.equal(urls.at(-1), 'wss://host.invalid/events?after=3');
  const next = link.watchThrows(generation, uuid(6), id => caught.push(id));
  first();
  emit(event);
  assert.deepEqual(caught, [fileId]);
  emit({ ...event, value: { ...event.value, subscriptionId: uuid(6), id: uuid(7) } });
  assert.deepEqual(caught, [fileId, fileId]);
  next();
  assert.deepEqual(subscriptions, [[generation, subscriptionId], [generation, uuid(6)], [null, null]]);
  delete native.subscribePetThrows; // old native app still has a working chat
  assert.equal(link.watchThrows(generation, uuid(9), assert.fail), undefined);
  stop();
});

test('foreground stage binds only matching mounted cards, drops offscreen and delayed callbacks, cancels on motion', async () => {
  const events = {}, subscription = [], timers = new Map(), effects = [];
  let flight, perform;
  const stage = { measureInWindow: callback => callback(0, 80, 360, 600) };
  const listen = (name, fn) => { events[name] = fn; return { remove() { delete events[name]; } }; };
  const appState = { currentState: 'active', addEventListener: listen };
  const { MiBoFileCatch } = load('screens/MiBoFileCatch.tsx', {
    react: { useRef: value => ({ current: value ?? stage }), useState: () => [undefined, value => { flight = value; }],
      useEffect: run => effects.push(run) },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { AppState: appState, AccessibilityInfo: { addEventListener: listen, isReduceMotionEnabled: async () => false },
      StyleSheet: { create: value => value } },
    '../components/MiBoActor': { canRenderPet:true },
    '../theme/tokens': { fileThrowArt: {}, radius: {} }, '../mibo/pet-throw': pet,
  }, {
    setTimeout: (fn, ms) => { timers.set(fn, ms); return fn; }, clearTimeout: fn => timers.delete(fn),
  });
  const targets = pet.fileTargets();
  const watchThrows = (receive,play) => { perform = play; subscription.push(receive); return () => subscription.push(null); };
  const tree = MiBoFileCatch({ watchThrows, targets, topInset: 80, bottomInset: 110 });
  assert.equal(tree.props.pointerEvents, 'none');
  const cleanup = effects[0]();
  await flush();
  const receive = subscription.at(-1);
  receive(fileId);
  assert.equal(flight, undefined);
  const invisible = targets.register(fileId, { measureInWindow: fn => fn(80, 35, 135, 48) });
  receive(fileId);
  assert.equal(flight, undefined);
  const visible = targets.register(fileId, { measureInWindow: fn => fn(80, 120, 135, 48) });
  assert.equal(flight, undefined, 'mounting a history card cannot replay a dropped cue');
  const score = {length:600,steps:[{ action:'wave' }]};
  const pending = perform(score);
  const gesture = flight;
  receive(fileId);
  assert.equal(await pending, false, 'real catch preempts a still-loading gesture');
  gesture.start();
  assert.equal(await perform(score), false, 'new gestures cannot interrupt a catch');
  assert.deepEqual(flight.card, { x: 80, y: 40, width: 135, height: 48 });
  const first = flight;
  assert.deepEqual([...timers.values()], [2700], 'wait for the cold GLB only for a bounded interval');
  receive(fileId);
  assert.equal(flight, first, 'an active receipt cannot be restarted');
  first.playing();
  assert.deepEqual([...timers.values()], [1900], 'give the complete clip a new deadline on native readiness');
  targets.moved();
  assert.equal(flight, undefined);
  receive(fileId);
  first.playing();
  first.finish();
  assert.notEqual(first.key, flight.key);
  assert.deepEqual([...timers.values()], [2700], 'late callback from another surface is inert');
  events.blur();
  assert.equal(flight, undefined);
  assert.equal(subscription.at(-1), null);
  events.focus();
  events.change('background');
  assert.equal(subscription.at(-1), null);
  events.change('active');
  assert.equal(flight, undefined);
  events.reduceMotionChanged(true);
  assert.equal(subscription.at(-1), null);
  events.reduceMotionChanged(false);
  invisible();
  visible();
  let delayed;
  const remove = targets.register(fileId, { measureInWindow: fn => { delayed = fn; } });
  subscription.at(-1)(fileId);
  remove();
  delayed(80, 120, 135, 48);
  assert.equal(flight, undefined);
  cleanup();
  assert.equal(timers.size, 0);
  assert.equal(Object.keys(events).length, 0);
});

test('MiBo photo rows stay outside text scroll windows and photo-only replies have no bubble', () => {
  const { MiBoChat } = load('screens/MiBoChat.tsx', {
    react: { memo: fn => fn, useRef: current => ({ current }), useState: initial => [initial, () => {}],
      useMemo: fn => fn(), useEffect() {}, useImperativeHandle() {} },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Pressable: 'pressable', FlatList: 'list' },
    '../components/markdown/MessageWindow': {MiBoBody:{Provider:'window'}},
    '../mibo/host-connections': {connectionTarget:()=>null},
    '../mibo/voice-cards': { voiceTimeline: messages => messages.map(message => ({ message })) },
    '../theme/theme-context': { useThemedStyles: () => ({}), useTheme: () => ({ colors: {} }) },
    '../mibo/chat-args': { hasReadReceipt: () => false }, '../session/chat-scroll': { chatHistoryAnchor() {} },
    '../mibo/pet-throw': pet, '../mibo/portrait': portrait, '../mibo/delivery-card': delivery,
  });
  const messages = ['', 'caption'].map((text,i) => ({
    role:'assistant', ref:'image:'+i, text, files:[{id:fileId,path:'mibo-image-'+fileId+'.png'}],
  }));
  const actions = [];
  const tree = MiBoChat({messages, outgoing:[], watchThrows(){}, loadGenerated: async () => 'uri',
    onOpenDelivery:id=>actions.push('open:'+id),onSaveDelivery:id=>actions.push('save:'+id)});
  const {data,renderItem,showsVerticalScrollIndicator}=tree.props.children[0].props.children.props;
  assert.equal(showsVerticalScrollIndicator,false);
  const nodes = n => Array.isArray(n) ? n.flatMap(nodes) : n?.props ? [n,...nodes(n.props.children)] : [];
  for (const item of data) {
    const row = renderItem({item});
    const all = nodes(row.type(row.props));
    const windows = all.filter(n=>n.type==='window');
    assert.equal(windows.length,item.message.text ? 1 : 0);
    const photos = all.filter(n=>n.type?.name==='GeneratedPhoto');
    assert.equal(photos.length,1);
    assert.ok(!nodes(windows).includes(photos[0]));
    const {id,open,save}=photos[0].props;
    open(id); save(id);
  }
  assert.deepEqual(actions,['open:'+fileId,'save:'+fileId,'open:'+fileId,'save:'+fileId]);
});

test('actual chat binds only published files, not local uploads or filenames, and keeps user save actions intact', () => {
  const { MiBoChat } = load('screens/MiBoChat.tsx', {
    react: { memo: fn => fn, useRef: current => ({ current }), useState: initial => [initial, () => {}],
      useMemo: fn => fn(), useEffect() {}, useImperativeHandle() {} },
    'react/jsx-runtime': { jsx, jsxs: jsx },
    'react-native': { Pressable: 'pressable', FlatList: 'list' },
    '../mibo/voice-cards': { voiceTimeline: messages => messages.map(message => ({ message })) },
    '../theme/theme-context': { useThemedStyles: () => ({}), useTheme: () => ({ colors: {} }) },
    '../mibo/chat-args': { hasReadReceipt: () => false }, '../session/chat-scroll': { chatHistoryAnchor() {} },
    '../mibo/pet-throw': pet, '../mibo/portrait': portrait, '../mibo/delivery-card': delivery,
  });
  const actions = [];
  const messages = ['assistant', 'user', 'user'].map((role, i) => ({
    role, ref: i === 2 ? 'pending:2' : 'published:' + i, text: '', attachedFileNames: ['input.pdf'],
    files: [{ id: fileId, path: 'result.pdf' }],
  }));
  const tree = MiBoChat({ messages, activity: { queued: new Set() }, outgoing: [], watchThrows() {},
    onOpenDelivery: id => actions.push('open:' + id), onSaveDelivery: id => actions.push('save:' + id) });
  const [pull, stage] = tree.props.children;
  const { data, renderItem } = pull.props.children.props;
  const { targets } = stage.props;
  function findCard(node) {
    if (Array.isArray(node)) return node.map(findCard).find(Boolean);
    if (!node?.props) return;
    if (node.type === 'pressable' && node.props.accessibilityRole === 'button') return node.props;
    return findCard(node.props.children);
  }
  for (const item of data) {
    const row = renderItem({ item });
    const card = findCard(row.type(row.props));
    const ref = {};
    const cleanup = card.ref(ref);
    assert.equal(targets.has(fileId, ref), !item.message.ref.startsWith('pending:'));
    assert.equal(targets.candidates('input.pdf').length, 0);
    cleanup?.();
    assert.equal(targets.candidates(fileId).length, 0);
    assert.deepEqual(actions, []);
    if (item === data.at(-1)) { card.onPress(); card.onLongPress(); }
  }
  assert.deepEqual(actions, ['open:' + fileId, 'save:' + fileId]);
});

test('actual chat sender opts in only on a live stage; no start ACK on dispatch, no replay on reconnect', async () => {
  const handlers = {}, acks = [], sent = [], rendered = [];
  const native = {
    connect: async () => {}, close() {},
    addListener: (name, listener) => { handlers[name] = listener; return { remove: () => delete handlers[name] }; },
    subscribePetThrows: async () => true, subscribePetStage: async () => true,
    confirmPetStart: async (...args) => { acks.push(args); },
    request: async (_url, _method, _headers, body) => {
      sent.push(JSON.parse(body).args[0]);
      return { status:200, body:'{"result":"ok"}' };
    },
  };
  const { MiBoLink } = load('mibo/link.ts', {
    './pet-throw': pet, './delivery-card': delivery, '../../modules/mibo-link': { __esModule: true, default: native },
  });
  const link = new MiBoLink({ instanceId, url:'https://host.invalid', credential:'mock' });
  const stop = link.subscribeEvents({ onState(){}, onEvent:assert.fail, onFailure:assert.fail });
  const emit = value => handlers.onMessage({data:JSON.stringify({channel:'mintbot:pet-perform',value})});
  await flush();
  const off = link.watchThrows(generation, subscriptionId, assert.fail);
  const { sendArgs } = await import('../src/mibo/chat-args.ts');
  const id = uuid(7);
  const args = sendArgs({generation,sequence:12},'挥手',{requestId:id});
  await link.rpc('send',args);
  assert.equal(sent[0].petTicket,undefined);
  let resolve;
  await link.enablePet(generation,subscriptionId, raw => new Promise(done => { rendered.push(raw); resolve=done; }));
  await link.rpc('send',args);
  assert.equal(args[0].petTicket,undefined);
  assert.deepEqual(sent[1].petTicket, { id, persona:'free',protocol:2,phone:{ generation,subscriptionId } });
  const frame = { id,generation,subscriptionId,performance:{steps:[{action:'wave'}]} };
  for (const key of ['id','generation','subscriptionId']) emit({...frame,[key]:uuid(8)});
  assert.deepEqual(rendered,[]);
  emit(frame); emit(frame);
  assert.equal(rendered.length,1);
  assert.deepEqual(acks,[]);
  resolve(true); await flush();
  assert.deepEqual(acks,[[id,subscriptionId,true]]);
  off(); link.retryNow(); await flush();
  await link.rpc('send',args);
  assert.equal(sent[2].petTicket,undefined);
  emit(frame);
  assert.equal(rendered.length,1);
  stop();
});

test('mobile retains its motion permission without a character picker', () => {
  const {MiBoMotionSetting} = load('components/MiBoAppearance.tsx',{
    react:{useState: v => [v,()=>{}],useEffect(){}},
    'react/jsx-runtime':{jsx,jsxs:jsx},
    './NeutralSwitch': { NeutralSwitch: 'switch' },
    'react-native':{StyleSheet:{}},
    '../theme/theme-context':{useThemedStyles:()=>({})},
  });
  const tree=MiBoMotionSetting({deviceId:uuid(8)});
  const toggle=tree.props.children[0].props.children[1];
  assert.equal(toggle.type,'switch');
  assert.equal(toggle.props.disabled,true);
  assert.doesNotMatch(JSON.stringify(tree), /选择本机形象|即将上线/);
});
