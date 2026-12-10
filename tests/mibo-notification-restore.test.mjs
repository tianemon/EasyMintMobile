import test from 'node:test';
import assert from 'node:assert/strict';
import { notificationRestoreTarget } from '../src/mibo/notification-restore.ts';

test('cold launch restores only the saved paired notification host', () => {
  const hosts = [{instanceId:'current'},{instanceId:'subscribed'}];
  assert.equal(notificationRestoreTarget({instanceId:'subscribed',state:'paused'},hosts), hosts[1]);
  assert.equal(notificationRestoreTarget({instanceId:'removed',state:'paused'},hosts), undefined);
  assert.equal(notificationRestoreTarget({instanceId:null,state:'paused'},hosts), undefined);
  for (const state of ['off','connecting','connected','reconnecting','permission','unauthorized','certificate']) {
    assert.equal(notificationRestoreTarget({instanceId:'subscribed',state},hosts), undefined);
  }
});
