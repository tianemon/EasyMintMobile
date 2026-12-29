import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { OrthographicCamera, Vector3 } from 'three';
import { bindMaid, wipeMs } from '../modules/mibo-pet/pose.mjs';
import { waitVignette, WAIT_WIPE_DELAY_MS, WAIT_WIPE_DURATION_MS } from '../src/mibo/pet-wait-vignette.ts';

function clock() {
  const pending = new Set();
  return { pending, set(fn, ms) { const item = {fn,ms}; pending.add(item); return item; },
    clear(item) { pending.delete(item); },
    run(ms) {
      const next = pending.values().next().value;
      assert.equal(next?.ms, ms);
      pending.delete(next);
      next.fn();
    } };
}
test('a quick reply produces no wipe; a slow reply produces one wipe then rests', () => {
  const timer = clock(), played = [];
  const flow = waitVignette(value => played.push(value), timer);
  flow.sync(true,true,false);
  flow.sync(false,true,false);
  assert.deepEqual(played, []);
  assert.equal(timer.pending.size,0);
  flow.sync(true,true,false);
  timer.run(WAIT_WIPE_DELAY_MS);
  flow.sync(true,true,false);
  timer.run(WAIT_WIPE_DURATION_MS);
  flow.sync(true,true,false);
  assert.deepEqual(played,['wiping','rest']);
  assert.equal(timer.pending.size,0);
  flow.sync(false,true,false);
  flow.sync(true,true,false);
  assert.equal(timer.pending.size,1);
  flow.dispose();
});
test('reply, tap, hidden/reduced motion and disposal cannot leave a vignette timer', () => {
  for (const cut of [flow=>flow.sync(false,true,false),flow=>flow.sync(true,true,true),
    flow=>flow.sync(true,false,false), flow=>flow.dispose()]) {
    const timer=clock(), played=[];
    const flow=waitVignette(value=>played.push(value),timer);
    flow.sync(true,true,false);
    timer.run(WAIT_WIPE_DELAY_MS);
    cut(flow);
    assert.equal(timer.pending.size,0);
    assert.notEqual(played.at(-1),'wiping');
  }
});
test('existing maid rig sweeps laterally on screen and returns cleanly; cue budgets agree', async () => {
  globalThis.self=globalThis;
  globalThis.createImageBitmap=async()=>({width:1,height:1});
  const file=readFileSync(new URL('../modules/mibo-pet/android/src/main/assets/em-pet/maid.glb',import.meta.url));
  const {scene}=await new Promise((resolve,reject)=>new GLTFLoader().parse(
    file.buffer.slice(file.byteOffset,file.byteOffset+file.byteLength),'',resolve,reject));
  const camera=new OrthographicCamera(-4.8,4.8,5.2,-5.2,.1,80);
  camera.position.set(0,4.8,21);
  camera.updateMatrixWorld();
  const move=bindMaid(scene), hand=scene.getObjectByName('HandL') ?? scene.getObjectByName('Hand.L');
  const point=()=>hand.getWorldPosition(new Vector3()).project(camera);
  move('still',0);
  const initial=point();
  const xs=[];
  for(let t=.14;t<=.84;t+=.01) {
    move('wipe',t*wipeMs);
    const {x,y}=point();
    assert.ok(Math.abs(x) < .86 && Math.abs(y) < .86, 'cloth would clip on screen');
    xs.push(x);
  }
  assert.ok(Math.max(...xs)-Math.min(...xs) > .20);
  move('wipe',wipeMs);
  assert.ok(initial.distanceTo(point())<.0001);
  assert.equal(wipeMs, WAIT_WIPE_DURATION_MS);
});
