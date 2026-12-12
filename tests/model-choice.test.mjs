import assert from 'node:assert/strict';
import test from 'node:test';
import { applyProjectModelChoice } from '../src/session/model-choice.ts';

test('waits for the host model before applying its thinking level', async () => {
  const events = [];
  let confirm;
  const result = applyProjectModelChoice({ current: 'old', model: 'new', thinking: 'high' }, {
    model: async (model) => { events.push(model); await new Promise(resolve => { confirm = resolve; }); },
    thinking: async (level) => { events.push(level); },
  });
  assert.deepEqual(events, ['new']);
  confirm();
  await result;
  assert.deepEqual(events, ['new', 'high']);
});

test('never changes the old model thinking if the model switch fails', async () => {
  await assert.rejects(applyProjectModelChoice({ current: 'old', model: 'new', thinking: 'high' }, {
    model: async () => { throw new Error('offline'); },
    thinking: async () => assert.fail('must not apply thinking to old model'),
  }), /offline/);
});

test('can change thinking without switching an already selected model', async () => {
  const events = [];
  await applyProjectModelChoice({ current: 'same', model: 'same', thinking: 'low' }, {
    model: async () => assert.fail('redundant switch'), thinking: async (level) => { events.push(level); },
  });
  assert.deepEqual(events, ['low']);
});
