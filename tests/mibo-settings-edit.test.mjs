import test from 'node:test';
import assert from 'node:assert/strict';
import { identityEdit, mayEditHostRole, mayEditHostSettings, roleEdit } from '../src/mibo/settings-edit.ts';

test('host-shared settings require positive management capability for the currently selected host', () => {
  for (const status of [undefined, { instanceId: 'A' }, {instanceId:'B',access:{manage:true}}, {instanceId:'A',access:{manage:false}}]) {
    assert.equal(mayEditHostSettings(status, 'A'), false);
  }
  assert.equal(mayEditHostSettings({instanceId:'A',access:{manage:true}}, 'A'), true);
});
test('identity patch only writes changed fields, never unrelated host preferences', () => {
  const base={name:'MiBo',style:'maid',chatThinking:'high',model:{id:'test'},automaticFollowUps:true};
  assert.deepEqual(identityEdit(base,' 新名 ','maid'), {name:'新名'});
  assert.deepEqual(identityEdit(base,'MiBo','teacher'), {preferences:{style:'teacher'}});
  assert.deepEqual(identityEdit(base,' MiBo ','maid'), {});
  assert.throws(()=>identityEdit(base,'   ','maid'));
});
test('role edit uses revision captured on opening, not current remote revision', () => {
  assert.deepEqual(roleEdit({revision:'old',rules:'keep',personality:'old'},'new','keep'),{role:{personality:'new',rules:'keep'},revision:'old'});
});

test('active host can grant role editing without granting identity changes', () => {
  const roleOnly = { instanceId: 'A', access: { manage: false, editRole: true } };
  assert.equal(mayEditHostRole(roleOnly, 'A'), true);
  assert.equal(mayEditHostSettings(roleOnly, 'A'), false);
  assert.equal(mayEditHostRole(roleOnly, 'B'), false);
  assert.equal(mayEditHostRole(roleOnly, undefined), false);
  assert.equal(mayEditHostRole(undefined, 'A'), false);
  assert.equal(mayEditHostRole({ instanceId: 'A', access: { manage: true } }, 'A'), true);
  assert.equal(mayEditHostRole({ instanceId: 'A', access: { manage: false } }, 'A'), false);
  assert.equal(mayEditHostRole({ instanceId: 'A', access: { manage: false, editRole: 'true' } }, 'A'), false);
});
