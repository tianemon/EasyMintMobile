import assert from 'node:assert/strict';
import test from 'node:test';
import { endedVoiceCards, voiceTimeline } from '../src/mibo/voice-cards.ts';

const voice=(id,started,endedAt,completed=true,complete=true)=>({
  id,started,endedAt,completed,complete,summary:'fixture',count:2,
});
const msg=(ref,timestamp)=>({ref,timestamp});

test('only ended calls reach chat; partial completed transcripts remain visible',()=>{
  const active=voice('active',400,undefined,false);
  const ended=voice('ended',300,350);
  const partial=voice('partial',200,250,true,false);
  assert.deepEqual(endedVoiceCards([active,ended,partial]),[ended,partial]);
});

test('inverted timeline inserts call end times, preserves host tie ordering and never duplicates a message',()=>{
  const messages=[msg('pending:now',500),msg('newest',300),msg('at-same-time',300),msg('oldest',100)];
  const calls=[voice('older',140,160),voice('latest',130,350),voice('active',490,undefined,false),voice('same',210,300)];
  assert.deepEqual(voiceTimeline(messages,calls).map(row=>row.key),
    ['pending:now','voice:latest','newest','at-same-time','voice:same','voice:older','oldest']);
  assert.deepEqual(voiceTimeline([],calls).map(row=>row.key),['voice:latest','voice:same','voice:older']);
});
