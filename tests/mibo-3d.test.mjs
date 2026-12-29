import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { Box3, Vector3 } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { bindMaid, poseMs } from '../modules/mibo-pet/pose.mjs';
import { catchMotion } from '../src/mibo/pet-throw.ts';

const assets = new URL('../modules/mibo-pet/android/src/main/assets/em-pet/', import.meta.url);
// Node has no browser image decoder. Exercise real geometry, skinning and morph data.
globalThis.self = globalThis;
globalThis.createImageBitmap = async () => ({width:1,height:1});
const files = readdirSync(assets).filter(name=>name.endsWith('.glb')).sort();
const rigs = await Promise.all(files.map(async file=>{
  const bytes=readFileSync(new URL(file,assets));
  return new GLTFLoader().parseAsync(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),'');
}));
test('all six mobile rigs are standalone and keep the R7 face and embedded texture', () => {
  assert.deepEqual(files,['builder','catgirl','energy','maid','overtime','teacher'].map(c=>c+'.glb'));
  for(const {parser} of rigs){
    const {skins,images,buffers,meshes}=parser.json;
    assert.equal(skins[0].joints.length,112);
    assert.equal(images[0].mimeType,'image/png');
    assert.ok(images[0].bufferView!==undefined&&buffers.every(buffer=>!buffer.uri));
    assert.deepEqual(meshes[1].extras.targetNames,['happy','blink','winkL','winkR','lookRight','lookUp','browL']);
  }
  const png = readFileSync(new URL('../assets/mibo/maid-portrait.png', import.meta.url));
  assert.equal(png.readUInt32BE(16), 256);
  assert.equal(png.readUInt32BE(20), 256);
  assert.equal(png[25], 6); // RGBA
});

for (const [index,model] of rigs.entries()) {
test(files[index]+' actual mobile armature: two hands meet the animated paper edges throughout the catch', () => {
  const { scene } = model;
  const pose = bindMaid(scene);
  const track = catchMotion({ x: 0, y: 0, width: 380, height: 640 }, { x: 20, y: 200, width: 140, height: 52 });
  for (const t of [.32, .4, .49, .59]) {
    pose('catch', t * poseMs.catch);
    scene.updateMatrixWorld(true);
    const index = track.times.indexOf(t);
    for (const [side, sign] of [['L', 1], ['R', -1]]) {
      const p = scene.getObjectByName('Hand'+side).localToWorld(new Vector3(0, -.18, .06));
      // 96 × 104 dp; orthographic camera spans 9.6 × 10.4 world units.
      const scale = track.bodyScale[index] * 10;
      const dx = track.bodyX[index] + p.x * scale - (track.paperX[index] + sign * 20 * track.paperScale[index]);
      const dy = track.bodyY[index] + (4.8 - p.y) * scale - track.paperY[index];
      assert.ok(Math.hypot(dx, dy) < 4, side + ' misses the paper at ' + t);
    }
  }
});

test(files[index]+' all local poses fit the transparent viewport and leave no gestures stuck', () => {
  const { scene } = model;
  const pose = bindMaid(scene);
  const wrist = () => scene.getObjectByName('HandL').getWorldPosition(new Vector3());
  pose('still', 0);
  const resting = wrist();
  for (const [cue, duration] of Object.entries(poseMs)) {
    for (const t of [0, .25, .5, .75, 1]) {
      pose(cue, duration * t);
      scene.updateMatrixWorld(true);
      const { min, max } = new Box3().setFromObject(scene, true);
      assert.ok(min.x > -4.8 && min.y > -.4 && max.x < 4.8 && max.y < 10, cue);
      if (cue === 'wave' && t === .5) assert.ok(wrist().y > resting.y + 2);
    }
    if (cue === 'working') assert.ok(wrist().z > resting.z + .4);
    else assert.ok(wrist().distanceTo(resting) < 1e-6);
  }
});

}

test('receipt clip follows native first-frame acknowledgement, not an independently invoked preset', () => {
  const source = readFileSync(new URL('../src/screens/MiBoFileCatch.tsx', import.meta.url), 'utf8');
  assert.match(source, /if \(!ready\) return;/);
  assert.match(source, new RegExp('duration: ' + poseMs.catch));
  assert.match(source, /cue="catch" onPlaying=.*setReady\(true\).*onUnavailable=\{flight.finish\}/);
  const preview = readFileSync(new URL('../src/components/MiBoActor.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(preview, /cue="catch"/);
  assert.ok(!source.includes('Animated.Image'));
});

import { prepareMobilePet, bindMobilePet, registerMobilePet } from '../src/mibo/mobile-pet.ts';

test('portable action schema rejects reserved events, unsafe input, overlap and unbounded scores', () => {
  for (const step of [
    {action:'catch'}, {action:'clip'}, {action:'chair_in'}, {action:'working'}, {action:'glance'},
    {action:'nod', side:'left'}, {action:'blink', execute:'not data'}, {action:'smile',intensity:NaN},
    {action:'tilt',parallel:[{action:'nod'}]}, {action:'wave',parallel:[{action:'offer_hand',side:'left'}]},
  ]) assert.equal(prepareMobilePet({steps:[step]}),undefined);
  assert.equal(prepareMobilePet({steps:Array(3).fill({action:'wait',durationMs:3000,repeat:4})}),undefined);
  const score=prepareMobilePet({steps:[{action:'look_away'},{action:'wait',holdMs:400}]});
  assert.equal(score.steps.at(-1).action,'look_back');
});

for(const [index,model] of rigs.entries())test(files[index]+' performs timed parallel waving and single-eye blink, then returns to rest', () => {
  const {scene}=model;
  const plan=prepareMobilePet({steps:[{action:'wave',side:'left',durationMs:600,holdMs:100,delayMs:200,
    repeat:2,parallel:[{action:'blink',side:'right'},{action:'offer_hand',side:'right'}]}]});
  const pose=bindMaid(scene);
  let face;
  scene.traverse(n=>{if(n.morphTargetDictionary?.winkR!==undefined)face=n;});
  const wink=side=>face.morphTargetInfluences[face.morphTargetDictionary['wink'+side]];
  const arm=side=>scene.getObjectByName('UpperArm'+side).rotation;
  assert.equal(plan.length,1600);
  pose(plan,150);
  assert.equal(wink('R'),0);
  for(const ms of [550,1250]){
    pose(plan,ms);
    assert.equal(wink('L'),0);
    assert.equal(wink('R'),1);
    assert.ok(arm('L').z>1);
    assert.ok(arm('R').x<-.8);
  }
  pose(plan,1600);
  assert.equal(wink('R'),0);
  assert.ok(Math.abs(arm('L').z)<1e-7);
});

test('voice cannot move a disabled, unpaired, replaced or detached surface',async()=>{
  const raw={steps:[{action:'smile'}]};
  assert.equal(bindMobilePet('a'),undefined);
  const remove=registerMobilePet('a',async()=>true);
  const play=bindMobilePet('a');
  assert.equal(bindMobilePet('b'),undefined);
  assert.equal(await play(raw),true);
  assert.equal(await play({steps:[{action:'catch'}]}),false);
  const second=registerMobilePet('a',async()=>true);
  remove();
  assert.equal(await play(raw),false);
  assert.equal(await bindMobilePet('a')(raw),true);
  second();
  assert.equal(bindMobilePet('a'),undefined);
});
