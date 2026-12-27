import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { closeDialog, currentDialog, showDialog, subscribeDialogs } from '../src/components/dialogs.ts';

test('disconnected project notices coalesce and preserve the actual reason', () => {
  const events = [];
  const unsubscribe = subscribeDialogs(() => events.push(currentDialog()?.title));
  for (let i=0; i<3; i++) showDialog('EasyMint', '电脑尚未连接');
  const dialog = currentDialog();
  assert.equal(dialog.connection, true);
  assert.match(dialog.message, /电脑尚未连接/);
  assert.match(dialog.message, /局域网/);
  closeDialog(dialog.id);
  unsubscribe();
  assert.deepEqual(events, ['暂时无法连接电脑', undefined]);
});

test('back and stale double taps cannot accept another confirmation', () => {
  let count = 0;
  const actions = [{text: '取消', style: 'cancel'}, {text: '移除', style: 'destructive', onPress: () => count++}];
  showDialog('移除？','设备 A',actions);
  showDialog('移除？','设备 B',actions);
  const a = currentDialog().id;
  closeDialog(a);
  closeDialog(a,1);
  assert.equal(count,0);
  const b = currentDialog().id;
  closeDialog(b,1);
  closeDialog(b,1);
  assert.equal(count,1);
  assert.equal(currentDialog(),undefined);
});

test('mobile app surfaces do not fall back to OS alerts or stroked controls', () => {
  const root = new URL('../src/',import.meta.url);
  for (const file of ['../App.tsx', ...readdirSync(root,{recursive:true}).filter(name=>/\.tsx?$/.test(name))]) {
    const source = readFileSync(new URL(file,root),'utf8');
    assert.doesNotMatch(source,/\b(?:Alert\.alert|ToastAndroid\.show|ActionSheetIOS\.showActionSheetWithOptions)\s*\(/,file);
    assert.doesNotMatch(source,/\bborder(?:Left|Right|Top|Bottom)?Width\s*:/,file);
  }
});
