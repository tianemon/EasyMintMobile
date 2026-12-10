import assert from 'node:assert/strict';
import test from 'node:test';
import {createVoiceMeter, displayLevel, voiceMeterBars, voiceMeterMaxHeight} from '../src/mibo/voice-meter.ts';

test('desktop cadence: audio enters the right edge, interpolates to the left and decays to a flat line',()=>{
  const meter=createVoiceMeter();
  const quiet=meter.frame(0,false);
  assert.equal(quiet.heights.length,voiceMeterBars);
  assert.ok(quiet.heights.every(x=>x===2));
  meter.push(.8);
  assert.equal(meter.frame(27,false).speaking,false);
  const hit=meter.frame(54,false);
  assert.equal(hit.speaking,true);
  assert.ok(hit.heights.at(-1)>10);
  assert.equal(hit.heights.at(-2),2);
  assert.ok(meter.frame(81,false).heights.at(-2)>2);
  for(let step=2;step<36;step++)meter.frame(step*54,false);
  assert.deepEqual(meter.frame(36*54,false),quiet);
});
test('reset removes previous audio; reduced-motion renders a flat meter while preserving activity',()=>{
  const meter=createVoiceMeter();meter.push(1);
  const still=meter.frame(0,true);
  assert.equal(still.speaking,true);
  assert.deepEqual(still.heights,Array(voiceMeterBars).fill(2));
  meter.reset();
  assert.equal(meter.frame(54,false).speaking,false);
});

test('sustained peak uses the enlarged 38dp ceiling without overshooting', () => {
  const meter = createVoiceMeter();
  let frame;
  for (let i = 0; i < 50; i++) { meter.push(1); frame = meter.frame(i * 54, false); }
  assert.equal(voiceMeterMaxHeight, 38);
  assert.equal(Math.max(...frame.heights), voiceMeterMaxHeight);
});

test('remote RTC and PCM at the same RMS produce the same waveform strength, with no system-volume input',async()=>{
  const {createRtcPlaybackLevel}=await import('../src/mibo/voice-meter.ts');
  const stats=createRtcPlaybackLevel(),base={id:'remote',type:'inbound-rtp',kind:'audio'};
  const expected=displayLevel(.08);
  assert.ok(expected>.38 && expected<.41);
  assert.ok(Math.abs(stats([{...base,audioLevel:.08}])-expected)<.001);
  assert.equal(stats([{...base,type:'media-source',audioLevel:1}]),0);
  assert.equal(stats([{...base,totalAudioEnergy:1,totalSamplesDuration:2,packetsReceived:99}]),0);
  assert.ok(Math.abs(stats([{...base,totalAudioEnergy:1.00064,totalSamplesDuration:2.1,packetsReceived:100}])-expected)<.001);
  assert.equal(stats([{...base,totalAudioEnergy:1.00064,totalSamplesDuration:2.1,packetsReceived:100,audioLevel:.08}]),0);
  assert.equal(stats([{...base,audioLevel:0}]),0);
});
test('one measured RTC sample covers the display cadence, then decays when statistics stop',()=>{
  const m=createVoiceMeter();m.sample(.6,0);
  const first=m.frame(0,false).heights.at(-1),second=m.frame(54,false).heights.at(-1);
  assert.ok(second>first);
  m.frame(108,false);for(let i=3;i<=36;i++)m.frame(i*54,false);
  assert.ok(m.frame(36*54,false).heights.every(x=>x===2));
  m.sample(.8,2000);m.reset();assert.equal(m.frame(2000,false).speaking,false);
});
