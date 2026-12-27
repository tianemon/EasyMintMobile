import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { projectPromptOptimizer } from '../src/session/prompt-optimization.ts';
import { composer } from './composer-fixture.mjs';

function request(overrides = {}) {
  const calls = [];
  const response = Promise.withResolvers();
  const client = { async command(name, args) {
    calls.push([name, args]);
    if (name === 'prompt.optimize') return response.promise;
  } };
  const optimizePrompt = projectPromptOptimizer({
    client, projectId: 'project', sessionId: 'a', enabled: true,
    provider: { currentModel: 'default' }, model: 'selected', thinking: 'high',
    randomId: () => 'request', ...overrides,
  });
  return { calls, response, optimizePrompt };
}

test('only a connected capable desktop and selected project offer optimization', () => {
  for (const missing of [{ client: null }, { projectId: '' }, { enabled: false }, { provider: null }]) {
    assert.equal(request(missing).optimizePrompt, undefined);
  }
});

test('cancel targets the original request and a late reply cannot replace a changed draft', async () => {
  for (const update of [{ draft: '已修改' }, { dictationOwner: 'session-b' }, { compacting: true },
    { optimizePrompt: request().optimizePrompt }]) {
    const { optimizePrompt, calls, response } = request();
    const edits = [];
    const props = { optimizePrompt, onDraftChange: value => edits.push(value) };
    const render = composer();
    const button = render(props).find(n => n.props.accessibilityLabel === '优化提示词');
    button.props.onPress();
    button.props.onPress();
    render({ ...props, ...update });
    assert.deepEqual(calls, [
      ['prompt.optimize', { projectId: 'project', sessionId: 'a', data: {
        requestId: 'request', prompt: '草稿', model: 'selected', thinkingLevel: 'high',
      } }],
      ['prompt.optimize.cancel', { projectId: 'project', sessionId: 'a', data: { requestId: 'request' }, timeoutMs: 4000 }],
    ]);
    response.resolve({ text: '旧回复' });
    await setImmediate();
    assert.deepEqual(edits, []);
  }
});

test('only a successful result updates the original draft and releases its cancellation handler', async () => {
  for (const fail of [false, true]) {
    const { optimizePrompt, response, calls } = request({ model: '' });
    const edits = [], notices = [];
    const render = composer({ notice: message => notices.push(message) });
    const props = { optimizePrompt, onDraftChange: text => edits.push(text) };
    render(props).find(n => n.props.accessibilityLabel === '优化提示词').props.onPress();
    if (fail) response.reject(new Error('offline'));
    else response.resolve({ text: '  新结果  ' });
    await setImmediate();
    render({ ...props, draft: '之后的编辑' });
    assert.equal(calls.length, 1);
    assert.equal(calls[0][1].data.model, 'default');
    assert.deepEqual(edits, fail ? [] : ['新结果']);
    assert.deepEqual(notices, fail ? ['提示词优化失败，原文已保留'] : []);
  }
});
