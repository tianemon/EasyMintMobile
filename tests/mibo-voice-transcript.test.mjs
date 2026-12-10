import assert from 'node:assert/strict';
import test from 'node:test';
import {formatVoiceTranscript} from '../src/mibo/voice-transcript.ts';

test('mobile transcript preserves the first-person text and never merges different speakers',()=>{
  const input=[
    {role:'assistant',text:'我来查。',start:1600,end:1700},
    {role:'user',text:'你帮我',start:1000,end:1400},
    {role:'user',text:'查一下。',start:1450,end:1650},
  ];
  assert.equal(formatVoiceTranscript(input),'0:01 用户：你帮我查一下。\n0:01 MiBo：我来查。');
  assert.equal(input[1].text,'你帮我');
});
