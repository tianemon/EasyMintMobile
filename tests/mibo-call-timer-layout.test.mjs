import assert from 'node:assert/strict';
import test from 'node:test';
import {callTimerLayout} from '../src/mibo/call-timer-layout.ts';

test('call clock uses a fixed column; only font scale changes the panel width', () => {
  assert.deepEqual(callTimerLayout(1), {timerWidth:32,panelWidth:132});
  assert.deepEqual(callTimerLayout(0.85), callTimerLayout(1));
  assert.equal(callTimerLayout(1.4).panelWidth, 145);
  assert.deepEqual(callTimerLayout(2), callTimerLayout(1.6));
});
