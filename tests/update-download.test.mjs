import test from 'node:test';
import assert from 'node:assert/strict';
import { createDownloadController } from '../src/updates/download-controller.ts';

const update = { version: '0.4.4', url: 'https://github.com/tianemon/EasyMintMobile/releases/download/v0.4.4/EasyMint-v0.4.4.apk', size: 1000, sha256: 'a'.repeat(64) };
function fixture() {
  const calls = [];
  const state = { autoDownload: false, download: null };
  const native = {
    state: async () => structuredClone(state),
    start: async (version, url, size, sha256, assetId, wifiOnly) => {
      calls.push(wifiOnly);
      state.download = { version, url, size, sha256, assetId, wifiOnly, phase: 'waiting', bytes: 0 };
      return structuredClone(state);
    },
    setAutoDownload: async enabled => { state.autoDownload = enabled; return structuredClone(state); },
    cancel: async () => { state.download = null; return structuredClone(state); },
    install: async () => 'opened',
  };
  return { state, calls, native, controller: createDownloadController(native, url => calls.push(url)) };
}

test('only Wi-Fi automatic downloads are opt-in, explicit taps start immediately', async () => {
  const { controller, calls } = fixture();
  await controller.refresh();
  await controller.start(update, true);
  assert.deepEqual(calls, []);
  await controller.setAutoDownload(true);
  await controller.start(update, true);
  await controller.start(update, true);
  assert.deepEqual(calls, [true]);
  assert.equal(controller.getSnapshot().visible, false);
  controller.show();
  await controller.retry();
  assert.deepEqual(calls, [true,false]);
  assert.equal(controller.getSnapshot().visible, true);
});

test('a new controller recovers active downloads, opens the completed install dialog once and can cancel or retry', async () => {
  const { native, controller, state } = fixture();
  await controller.start(update);
  controller.hide();
  const reopened = createDownloadController(native, () => {});
  await reopened.refresh();
  assert.equal(reopened.getSnapshot().download.phase,'waiting');
  state.download.phase = 'downloading';
  state.download.bytes = 500;
  await reopened.refresh();
  assert.equal(reopened.getSnapshot().download.bytes,500);
  state.download.phase = 'ready';
  await reopened.refresh();
  assert.equal(reopened.getSnapshot().visible,true);
  reopened.hide();
  await reopened.refresh();
  assert.equal(reopened.getSnapshot().visible,false);
  await reopened.install();
  await reopened.cancel();
  assert.equal(reopened.getSnapshot().download,null);
});

test('an outstanding refresh cannot resurrect a cancelled job', async () => {
  const { native, controller } = fixture();
  await controller.start(update);
  let resolve;
  native.state = () => new Promise(r => { resolve = r; });
  const delayed = controller.refresh();
  const old = controller.getSnapshot().download;
  await controller.cancel();
  resolve({ autoDownload:false, download:old });
  await delayed;
  assert.equal(controller.getSnapshot().download,null);
});

test('browser fallback is user initiated and invalid digest cannot start an automatic download', async () => {
  const { controller,calls } = fixture();
  await controller.setAutoDownload(true);
  await controller.start({...update,sha256:null},true);
  assert.deepEqual(calls,[]);
  await controller.start({...update,sha256:null});
  assert.deepEqual(calls,[update.url]);
});
