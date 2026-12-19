// Android's portable subset of the desktop PetScore. Input has passed prepareMobilePet;
// all durations are explicit and a look_back tail has already been added when needed.
const ease = (t, mode) => mode === 'linear' ? t : mode === 'ease_in' ? t*t :
  mode === 'ease_out' ? 1-(1-t)**2 : t*t*(3-2*t);

export function sampleMobile(steps, elapsed) {
  const p = { look:0, up:0, tilt:0, nod:0, bow:0, shy:0, smile:0,
    arms:[{wave:0, hand:0, sway:0, blink:0}, {wave:0, hand:0, sway:0, blink:0}] };
  for (const step of steps) {
    const {durationMs:duration, holdMs:hold=0, delayMs:delay=0, repeat=1, easing, action} = step;
    const total = delay + (duration+hold)*repeat;
    const gaze = action === 'look_away' || action === 'look_back';
    if (elapsed >= total) {
      if (gaze) p.look = action === 'look_away' ? 1 : 0;
      elapsed -= total;
      continue;
    }
    if (elapsed < delay) break;
    const ms = (elapsed - delay) % (duration + hold);
    const t = (gaze || action === 'wait' ? Math.min(duration, ms) :
      ms - Math.min(hold, Math.max(0, ms - duration*.5))) / duration;
    const amount = ease(t, easing);
    if (gaze) p.look += ((action === 'look_away' ? 1 : 0) - p.look)*amount;
    const progress = easing && easing !== 'smooth'
      ? (t < .5 ? ease(2*t, easing) : 2-ease(2-2*t, easing))*.5 : amount;
    for (const layer of [step, ...(step.parallel ?? [])]) {
      const {action, target, side, intensity=1} = layer;
      const pulse = Math.sin(progress*Math.PI)*intensity;
      if (action === 'glance') {
        p.look += ((target === 'right' ? 1 : target === 'left' ? -1 : 0) - p.look)*pulse;
        p.up = (target === 'up' ? 1 : target === 'down' ? -1 : 0)*pulse;
      } else if (['tilt','nod','smile','bow','shy'].includes(action)) p[action] = pulse;
      else if (['wave','offer_hand','blink'].includes(action)) {
        const which = side ?? (action === 'blink' ? 'both' : 'left');
        for (const arm of which === 'both' ? p.arms : [p.arms[which === 'left' ? 0 : 1]]) {
          if (action === 'wave') {
            const w = easing ? progress : t;
            arm.wave = intensity * ease(Math.min(1, w*3.8, (1-w)*3.8), easing);
            arm.sway = arm.wave*Math.sin(w*Math.PI*6);
          } else if (action === 'offer_hand') arm.hand = pulse;
          else arm.blink = pulse;
        }
      }
    }
    break;
  }
  return p;
}

// The lightweight GLB has one combined blink morph. Derive left/right deltas once,
// only for free performance surfaces. No second model or texture is needed.
export function splitBlink(face) {
  const index = face.morphTargetDictionary.blink;
  if (index === undefined || face.morphTargetDictionary.winkL !== undefined) return;
  const geometry = face.geometry;
  for (const [name, sign] of [['winkL',1], ['winkR',-1]]) {
    const slot = geometry.morphAttributes.position.length;
    for (const attributes of Object.values(geometry.morphAttributes)) {
      const target = attributes[index].clone();
      for (let i=0; i<target.count; i++)
        if (geometry.attributes.position.getX(i)*sign < 0) target.setXYZ(i,0,0,0);
      target.name = name;
      attributes.push(target);
    }
    face.morphTargetDictionary[name] = slot;
    face.morphTargetInfluences.push(0);
  }
}
