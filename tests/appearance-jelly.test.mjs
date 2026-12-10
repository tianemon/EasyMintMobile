import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceJelly, JELLY_OVERHANG, jellyScale, jellyStrength } from '../src/theme/appearance-jelly.ts';

test('the settings thumb stays steady on slow drags and squeezes equally in either direction', () => {
  assert.equal(jellyStrength(0.1), 0);
  assert.equal(jellyStrength(0.8), 1);
  assert.equal(jellyStrength(-0.55), jellyStrength(0.55));
  assert.ok(jellyStrength(0.75) > jellyStrength(0.4));
});

test('a fast drag makes the thumb near-square and can bulge beyond the track', () => {
  for (const width of [60, 98, 150]) {
    const { x, y } = jellyScale(width, 46, 54);
    assert.ok(width * x <= 62 && width * x <= width);
    assert.ok(Math.abs(46 * y - (54 + JELLY_OVERHANG * 2)) < 1e-9);
  }
  assert.equal(jellyScale(0, 0, 0).x, 1);
});

test('the thumb travels through intermediate shapes before it returns and settles', () => {
  let state = { value: 0, velocity: 0 };
  for (let i = 0; i < 16; i++) {
    const before = state.value;
    state = advanceJelly(state.value, state.velocity, 1, 16, true);
    assert.ok(state.value - before < 0.18);
    assert.ok(state.value > before);
  }
  assert.ok(state.value > 0.8);
  const beforeRelease = state.value;
  state = advanceJelly(state.value, state.velocity, 0, 16, false);
  assert.ok(Math.abs(state.value - beforeRelease) < 0.08);
  let overshot = false;
  for (let i = 0; i < 70; i++) {
    state = advanceJelly(state.value, state.velocity, 0, 16, false);
    overshot ||= state.value < -0.01;
  }
  assert.ok(overshot);
  assert.ok(Math.abs(state.value) < 0.005);
});
