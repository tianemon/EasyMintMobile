import { sampleMobile, splitBlink } from './score.mjs';
// One local controller. Native state changes and touches play a finite gesture,
// then leave a rendered resting pose. A catch is never a user-callable action.
export const catchMs = 1360;
export const waveMs = 1220;
export const wipeMs = 1920;
export const poseMs = { wipe: wipeMs, wave: waveMs, catch: catchMs, still: 0, working: 760, idle: 460 };

const ramp = (x, a, b) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function bindMaid(scene, free = false) {
  const bones = new Map();
  const faces = [];
  scene.traverse(obj => {
    if (obj.isBone) bones.set(obj.name.replaceAll('.', ''), obj);
    if (obj.isSkinnedMesh && obj.morphTargetDictionary) faces.push(obj);
  });
  const bone = name => {
    if (!bones.has(name)) throw new Error('Missing joint: ' + name);
    return bones.get(name);
  };
  const head = bone('Head'), chest = bone('Chest');
  const arms = ['L', 'R'].map(side => ({
    arm: bone('UpperArm' + side), elbow: bone('Forearm' + side), wrist: bone('Hand' + side),
  }));
  function morph(name, amount) {
    for (const face of faces) {
      const index = face.morphTargetDictionary[name];
      if (index !== undefined) face.morphTargetInfluences[index] = amount;
    }
  }
  if (free) faces.forEach(splitBlink);
  return (cue, elapsed) => {
    morph('winkL', 0); morph('winkR', 0); morph('lookRight', 0);
    if (typeof cue === 'object') {
      const p = sampleMobile(cue.steps, elapsed);
      const [left,right] = p.arms;
      scene.rotation.y = .12;
      head.rotation.set(.19*p.nod+.1*p.bow+.18*p.shy-.24*p.up,
        .52*p.look-.12*(left.hand-right.hand), .23*p.tilt+.14*(left.wave-right.wave));
      chest.rotation.z = 0;
      chest.rotation.x = .35*p.bow+.075*(left.hand+right.hand);
      for (const [i,{arm,elbow,wrist}] of arms.entries()) {
        const side = i ? -1 : 1;
        const { wave, hand, sway } = p.arms[i];
        const shy = i ? 0 : p.shy*(1-Math.max(wave,hand));
        arm.rotation.set(-.95*hand-.19*shy,0,side*(1.19*wave+.22*hand));
        elbow.rotation.set(-.46*hand-1.34*shy,0,side*(1.05*wave+.19*sway-.52*shy));
        wrist.rotation.z = side*.24*sway;
      }
      const eyes = 1-Math.max(left.blink,right.blink);
      morph('blink',0); morph('winkL',left.blink); morph('winkR',right.blink);
      morph('lookRight',eyes*.58*p.look); morph('lookUp',eyes*.67*p.up);
      morph('happy',eyes*p.smile); morph('browL',.54*p.tilt);
      return;
    }
    const t = Math.min(1, elapsed / (poseMs[cue] || 1));
    // Two controlled lateral sweeps, with an eased reach and release.
    const wipe = cue === 'wipe' ? ramp(t, .02, .21) * (1 - ramp(t, .72, .92)) : 0;
    const sweep = wipe * Math.sin(ramp(t, .20, .73) * Math.PI * 4);
    const grab = cue === 'catch' ? ramp(t, .06, .30) * (1 - ramp(t, .57, .81)) : 0;
    const offer = cue === 'catch' ? ramp(t, .30, .54) * (1 - ramp(t, .67, .87)) : 0;
    const wave = cue === 'wave' ? ramp(t, 0, .24) * (1 - ramp(t, .72, 1)) : 0;
    const sway = wave * Math.sin(t * Math.PI * 8);
    const work = cue === 'working' ? ramp(t, 0, .62) : 0;
    const nod = cue === 'idle' ? Math.sin(Math.PI * t) : 0;
    scene.rotation.y = .12 - .12 * grab - .36 * work - .22 * wipe + .11 * sweep;
    head.rotation.set(.22 * work + .12 * nod - .19 * grab + .23 * offer + .17 * wipe, .15 * wave + .19 * sweep, .13 * wave - .075 * sweep);
    chest.rotation.x = .08 * work + .14 * offer + .08 * wipe;
    chest.rotation.z = -.08 * sweep;
    for (const [i, {arm, elbow, wrist}] of arms.entries()) {
      const side = i === 0 ? 1 : -1;
      const hand = i ? 0 : wipe;
      const slip = i ? 0 : sweep;
      arm.rotation.set(-.61 * grab + .42 * offer - .26 * work - .64 * hand, -.23 * slip,
        (i ? 0 : 1.19 * wave) - side * .015 * grab - .31 * hand + .48 * slip);
      elbow.rotation.set(-.55 * grab - .68 * work, -.18 * grab * side,
        (i ? 0 : 1.05 * wave + .19 * sway) - side * (.20 * grab + .27 * work) + .57 * hand + .16 * slip);
      wrist.rotation.z = i ? 0 : .24 * sway + .26 * sweep;
    }
    morph('happy', Math.max(wave, offer));
    morph('lookUp', grab * (1 - offer));
    morph('blink', cue === 'working' && t > .4 && t < .55 ? 1 : 0);
    morph('browL', work * .38);
  };
}
