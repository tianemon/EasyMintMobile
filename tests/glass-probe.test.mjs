import test from 'node:test';
import assert from 'node:assert/strict';
import {probeCenter, probeSize} from '../src/components/glass-probe.ts';
import {defaultProbe, validateProbe} from '../scripts/glass-lab/settings.mjs';

test('probe settings are bounded, numeric and independent from the material', () => {
  assert.deepEqual(validateProbe({...defaultProbe, draft:'not a channel field'}), defaultProbe);
  for (const update of [{width:999},{visible:2},{diameter:0},{circle:'1'},{reset:-1},{width:112.5}]) {
    assert.throws(()=>validateProbe({...defaultProbe,...update}));
  }
});
test('probe switches between the short composer and a true circle at its current centre', () => {
  const frame={width:384,height:544}, center={x:237,y:214};
  const pill=probeSize(frame,defaultProbe);
  const round=probeSize(frame,{...defaultProbe,circle:1});
  assert.deepEqual(pill,{width:168,height:48});
  assert.deepEqual(round,{width:96,height:96});
  for(const size of [pill,round])assert.deepEqual(probeCenter(frame,size,center),center);
});
test('dragging, resizing and opening the keyboard leave a reachable probe',()=>{
  for (const frame of [{width:384,height:544},{width:188,height:114},{width:120,height:550}]) {
    for (const circle of [0,1]) {
      const size=probeSize(frame,{...defaultProbe,circle,width:336,diameter:240});
      if(circle)assert.equal(size.width,size.height);
      for(const x of [-500,120,2000])for(const y of [-300,100,1900]){
        const pt=probeCenter(frame,size,{x,y});
        assert.ok(pt.x-size.width/2>=4 && pt.x+size.width/2<=frame.width-4);
        assert.ok(pt.y-size.height/2>=4 && pt.y+size.height/2<=frame.height-4);
      }
    }
  }
});
