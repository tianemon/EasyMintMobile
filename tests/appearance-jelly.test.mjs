import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceJelly, JELLY_OVERHANG, jellyScale, jellyStrength, jellyTurnCarry } from '../src/theme/appearance-jelly.ts';

test('the settings thumb stays steady on slow drags and squeezes equally in either direction', () => {
  assert.equal(jellyStrength(0.1), 0);
  assert.equal(jellyStrength(0.62), 1);
  assert.equal(jellyStrength(-0.55), jellyStrength(0.55));
  assert.ok(jellyStrength(0.75) > jellyStrength(0.4));
});

test('a short change of direction keeps compression without making slow drags squeeze', () => {
  const peak = jellyStrength(0.62);
  assert.equal(jellyTurnCarry(peak, 24), 1);
  assert.ok(jellyTurnCarry(peak, 42) > 0.6);
  assert.equal(jellyTurnCarry(peak, 80), 0);
  assert.equal(jellyTurnCarry(jellyStrength(0.12), 24), 0);
});

test('a fast drag brings width and height to the same diameter without clipping the vertical bulge', () => {
  for (const width of [60, 98, 150]) {
    const { x, y } = jellyScale(width, 46, 54);
    const diameter = Math.min(width, 54 + JELLY_OVERHANG * 2);
    assert.ok(Math.abs(width * x - diameter) < 1e-9);
    assert.ok(Math.abs(46 * y - diameter) < 1e-9);
    assert.ok(diameter > 54);
  }
  assert.deepEqual(jellyScale(0, 0, 0), { x: 1, y: 1 });
  assert.deepEqual(jellyScale(38, 46, 54), { x: 1, y: 1 });
});

test('the thumb travels through intermediate shapes before it returns and settles', () => {
  let state = { value: 0, velocity: 0 };
  for (let i = 0; i < 16; i++) {
    const before = state.value;
    state = advanceJelly(state.value, state.velocity, 1, 16, true);
    assert.ok(Math.abs(state.value - before) < 0.22);
  }
  assert.ok(state.value >= 0.96);
  for (let i = 0; i < 4; i++) state = advanceJelly(state.value, state.velocity, 1, 16, true);
  assert.ok(state.value >= 0.985);
  const beforeRelease = state.value;
  state = advanceJelly(state.value, state.velocity, 0, 16, false);
  assert.ok(Math.abs(state.value - beforeRelease) < 0.08);
  let overshot = false;
  for (let i = 0; i < 70; i++) {
    state = advanceJelly(state.value, state.velocity, 0, 16, false);
    overshot ||= state.value < -0.18;
  }
  assert.ok(overshot);
  assert.ok(Math.abs(state.value) < 0.005);
});
