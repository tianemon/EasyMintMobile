import test from 'node:test';
import assert from 'node:assert/strict';
import { longPaste } from '../src/mibo/long-paste.ts';
test('long text is transferred in full while typed context remains editable', () => {
  const text='开头🌙'+'长正文'.repeat(12000)+'\n末尾指令';
  const result=longPaste('前文待替换后文','前文'+text+'后文');
  assert.equal(result.remaining,'前文后文');
  assert.equal(result.file.pastedText,true);
  assert.equal(Buffer.from(result.file.data,'base64').toString(),text);
  assert.equal(longPaste('','🌙'.repeat(4999)),undefined);
  assert.ok(longPaste('','🌙'.repeat(5000)));
  assert.equal(longPaste(text,text+'。'),undefined);
});
