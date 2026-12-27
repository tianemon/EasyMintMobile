import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { maskedDark, sections, responseKeys, scopedProfiles, settings, blocks, displayValue, setValue, applyExample } from '../scripts/glass-lab/settings.mjs';

const assets = new URL('../modules/mint-lens/android/src/lab/assets/', import.meta.url);
const schema = JSON.parse(readFileSync(new URL('mint-lab.json', assets), 'utf8'));
const { baseline, limits, read, wire, validate } = settings(schema);
test('every lab control binds to the shader or native blur', () => {
  const s = readFileSync(new URL('mint-lab.agsl', assets), 'utf8');
  const refs = new Set([...s.matchAll(/@([A-Za-z0-9]+)/g)].map((m) => m[1]));
  assert.deepEqual(new Set([...refs, 'blur', 'frost', 'lineLevel']), new Set(limits.keys()));
  assert.equal(schema.groups.flatMap((g) => g.fields).length, 117);
  assert.deepEqual(validate(baseline), baseline);
  assert.equal(baseline[0].flat, 70);
  assert.equal(baseline[0].angle, -159.8);
  assert.equal(baseline[1].rim, 0);
});
test('old em-flat-1 profiles preserve the two themes and use degrees in the lab', () => {
  const old = {
    type: 'em-flat-1',
    cfg: {
      ...schema.switches,
      flat: 0.69,
      gain: 2.2,
      shine: 0.47,
      angle: (-128.2 * Math.PI) / 180,
      ior: 1.655,
      curvature: 0.988,
      uniform: true,
      axes: true,
    },
    darkRim: false,
    inversion: { night: true, power: 1, enabled: false },
    profiles: [{}, {}],
  };
  const legacy = read(old);
  assert.equal(legacy[0].flat, 69);
  assert.equal(legacy[0].angle, -128.2);
  assert.equal(legacy[1].shadeWidth, 1);
  assert.equal(legacy[0].lines, 0);
  assert.equal(legacy[1].rim, 0);
  assert.equal(legacy[1].convergence, 0);
  assert.equal(legacy[0].glassDepth, 1);
  old.profiles[1].shadeWidth = 1.8;
  assert.equal(read(old)[0].shadeWidth, 1);
  assert.equal(read(old)[1].shadeWidth, 1.8);
  assert.deepEqual(read({ type: 'mint-lab-1', profiles: read(old) }), read(old));
});
test('mirror is dark-only, non-destructive, and never sends unsafe values', () => {
  const p = structuredClone(baseline);
  p[1].flat = 69;
  p[1].invert = 3;
  assert.equal(wire(p)[1].flat, 29);
  assert.deepEqual(wire(p)[0], wire(baseline)[0]);
  assert.equal(p[1].flat, 69);
  for (const v of [0, Infinity, NaN, null, '0.8', 1.1]) {
    p[1].curvature = v;
    assert.throws(() => wire(p));
  }
});

test('older live exports keep the original appearance until the edge switch is enabled', () => {
  const profiles = structuredClone(baseline);
  for (const p of profiles) Object.assign(p,{lines:0,lineLevel:100,whiteLine:66,blackLine:22,whiteWidth:.45,blackWidth:.35,lineFade:60});
  const original=structuredClone(profiles);
  const keys = ['lines', ...schema.groups.find(g => g.id === 'lines').fields.map(([k]) => k)];
  for (const p of profiles) for (const k of keys) delete p[k];
  const restored = read({ type: 'mint-lab-1', profiles });
  assert.deepEqual(restored, original);
  assert.equal(restored[0].lines, 0);
  Object.assign(restored[0], {lines:1,whiteLine:72,blackWidth:0.5});
  assert.deepEqual(wire(restored), restored.map(({lineLevel, ...device}) => device));
  assert.equal(restored[1].lines,0);
});

test('all lab fields have one home in the card layout', () => {
  const keys = blocks(schema).flatMap(({ id, key, items }) => [
    ...(key === 'refraction' ? ['gain', 'bendStrength'] : [key]),
    ...items,
    ...(Object.hasOwn(schema.switches, id) ? [id] : []),
  ]);
  assert.deepEqual(keys.sort(), [...limits.keys()].sort());
});

test('refraction combines both legacy gains without changing the other optics', () => {
  const p = { ...baseline[1], gain: 2.2, bendStrength: 2.71 };
  assert.equal(displayValue(p, 'refraction'), 5.962);
  for (const v of [0, 1.56, 6.6, 12.4, 19.8, 0.12]) {
    setValue(p, 'refraction', v);
    assert.equal(displayValue(p, 'refraction'), v);
    validate([baseline[0], p]);
    assert.equal(p.bendEase, baseline[1].bendEase);
    assert.equal(p.bendPower, baseline[1].bendPower);
  }
});

test('edge master and individual lines only combine on transmission', () => {
  const pair = structuredClone(baseline);
  const p = pair[0];
  setValue(p, 'lineLevel', 50);
  setValue(p, 'whiteLine', 82);
  setValue(p, 'blackLine', 25);
  assert.equal(displayValue(p, 'lineLevel'), 50);
  const sent = wire(pair);
  assert.deepEqual([sent[0].whiteLine, sent[0].blackLine], [41, 12.5]);
  assert.equal('lineLevel' in sent[0], false);
  assert.deepEqual(sent[1], wire(baseline)[1]);
  for (const level of [0, 100, 200]) {
    setValue(p, 'lineLevel', level);
    assert.deepEqual([p.whiteLine, p.blackLine], [82, 25]);
    assert.equal(wire(pair)[0].whiteLine, Math.min(100, 82 * level / 100));
    assert.deepEqual(read({type:'mint-lab-1', profiles:pair}), pair);
  }
  setValue(p, 'lineLevel', 201);
  assert.throws(() => wire(pair));
});

test('old edge settings load at unity without changing phone values', () => {
  const profiles = baseline.map(({lineLevel, ...device}) => device);
  const restored = read({ type:'mint-lab-1', profiles });
  assert.deepEqual(restored.map(p => p.lineLevel), [100, 100]);
  assert.deepEqual(wire(restored), profiles);
});

test('profiles predating hybrid optics get neutral new fields and retain all edited values',()=>{
  const old=structuredClone(baseline);
  const fields=schema.groups.filter(g=>['geometry','gather','classic','faces','chroma'].includes(g.id)).flatMap(g=>g.fields);
  for(const p of old) for(const [key] of fields) delete p[key];
  const defaults = Object.fromEntries(fields.map(r=>[r[0],r[5]]));
  assert.deepEqual(read({type:'mint-lab-1',profiles:old}),old.map(p=>({...p,...defaults})));
  const p=read({type:'mint-lab-1',profiles:old})[0];
  assert.deepEqual([p.classicMix,p.convergence,p.faceMix,p.glassDepth,p.centerZoom,p.chromaGap],[0,0,0,1,1,0]);
});
test('fan reference and independent effects are valid for both themes',()=>{
  for(const name of ['fan','gather','split','faces']){
    const profiles=structuredClone(baseline);
    for(const p of profiles){
      applyExample(p,name);
      if(name==='fan')assert.deepEqual([p.ior,p.curveRise,p.bevelRatio,p.rayWidth,p.rayTravel,p.edgeBend],[1.95,.76,.16,2.15,.76,.4]);
      if(name==='gather')assert.ok(p.convergence>0 && p.classicMix===0);
      if(name==='split')assert.ok(p.chromaGap>0 && p.dispersion>3);
      if(name==='faces')assert.deepEqual([p.faceMix,p.inGlowTop,p.inGlowLeft,p.outShadeLeft,p.outShadeTop],[100,1,0,1,0]);
    }
    assert.deepEqual(read({type:'mint-lab-1',profiles}),profiles);
    wire(profiles);
  }
});

test('scoped import, reset and comparison leave the unselected theme untouched', () => {
  const edits = structuredClone(baseline);
  edits[0].lineLevel = 42;
  edits[1].whiteLine = 73;
  for (const i of [0, 1]) {
    const result = scopedProfiles(edits, baseline, i);
    assert.deepEqual(result[i], baseline[i]);
    assert.deepEqual(wire(result)[1-i], wire(edits)[1-i]);
    result[i].whiteLine = 0;
    assert.notEqual(baseline[i].whiteLine, 0);
  }
  assert.deepEqual(scopedProfiles(edits, baseline, 2), baseline);
  assert.equal(edits[0].lineLevel,42);
  assert.equal(edits[1].whiteLine,73);
  assert.throws(()=>scopedProfiles(edits, baseline, -1));
});

test('paired sections cover all groups and align corresponding controls', () => {
  const cards = blocks(schema);
  assert.deepEqual(sections.flatMap(s => s.pairs.flat()).sort(), cards.map(b => b.id).sort());
  const find = (id) => cards.find(b => b.id === id).items;
  assert.deepEqual(sections[0].pairs[0], ['focus', 'contact']);
  assert.deepEqual(find('focus').slice(0, 6), [responseKeys.focus, 'focusWidth', 'focusShift', 'focusFade', 'focusFall', 'focusEnds']);
  assert.deepEqual(find('contact').slice(0, 6), [responseKeys.contact, 'contactWidth', 'contactGap', 'contactSoft', 'contactFall', 'contactEnds']);
  assert.deepEqual(find('faces'), ['Top','Bottom','Left','Right'].flatMap(side=>['inGlow'+side,'outShade'+side]));
});

test('outer response is independent from inner glow and defaults off on old imports', () => {
  const old = structuredClone(baseline);
  for(const p of old) delete p.shadowAdaptive;
  const loaded=read({type:'mint-lab-1',profiles:old});
  assert.equal(loaded[1].shadowAdaptive,0);
  loaded[1].shadowAdaptive=.75;
  loaded[1].adaptive=.25;
  assert.deepEqual(read({type:'mint-lab-1',profiles:loaded}),loaded);
  assert.equal(wire(loaded)[1].shadowAdaptive,.75);
  assert.equal(wire(loaded)[1].adaptive,.25);
  assert.deepEqual(loaded[0],{...baseline[0],shadowAdaptive:0});
  applyExample(loaded[0],'faces');
  assert.equal(loaded[0].shadowAdaptive,1);
  assert.equal(loaded[0].adaptive,1);
  assert.equal(loaded[1].adaptive,.25);
});

test('pinned light and dark profiles retain the original independent gains and response', () => {
  assert.deepEqual(baseline.map(p=>[p.blur,p.frost]),[[15,20],[15,20]]);
  const old = baseline.map(({railPull, darkMask, ...saved}) => saved);
  assert.deepEqual(read({type:'mint-lab-1', profiles:old}), baseline);
  assert.deepEqual(baseline.map(p => [p.lineLevel,p.whiteLine,p.blackLine,p.shadowAdaptive,p.shade]),
    [[100,41,33,1,1],[104,28,51,1,0]]);
  assert.deepEqual(wire(baseline).map(p=>p.whiteLine),[41,28*1.04]);
});

test('masked dark is an independent copy with neutral light transport', () => {
  const light = {...baseline[0], railPull:65, shadowAdaptive:0.65};
  const dark = maskedDark(light);
  assert.deepEqual(dark, {...light, night:2, invert:0, darkMask:18});
  const [a,b] = wire([light,dark]);
  assert.deepEqual(b, {...a, night:2, invert:0, darkMask:18});
  dark.shadowAdaptive = 0;
  assert.equal(light.shadowAdaptive,0.65);
});
