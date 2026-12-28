import test from 'node:test';
import assert from 'node:assert/strict';
import {modelKeyChange} from '../src/mibo/host-model-settings.ts';

test('model key replacement retains host revision and configuration and only writes selected Key', () => {
  const base = { current: 'second', revision: 'viewed', configs: {
    first: { id: 'first', model: 'current-model', keyConfigured: true, keyLength: 34, extraModel: 'keep', apiKey: '' },
    second: { id: 'second', model: 'other-model', authType: 'oauth', keyConfigured: false, apiKey: '' },
  } };
  assert.deepEqual(modelKeyChange(base, 'first', '  replacement  '), {
    current: 'second', revision: 'viewed', configs: {
      first: { id: 'first', model: 'current-model', extraModel: 'keep', apiKey: 'replacement' },
      second: { id: 'second', model: 'other-model', authType: 'oauth', apiKey: '' },
    },
  });
  assert.equal(base.configs.first.apiKey, '');
  assert.throws(() => modelKeyChange(base, 'second', 'replace'), /不支持/);
  assert.throws(() => modelKeyChange(base, 'first', 'invalid\nkey'), /空格或换行/);
});
