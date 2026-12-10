import assert from 'node:assert/strict';
import test from 'node:test';
import { listBottomPadding, listFabGap, listFabSize, tabBarHeight } from '../src/theme/layout.ts';

test('list clearance follows the measured bar and leaves the last row clear of the FAB', () => {
  const largerNavHeight = tabBarHeight + 18;
  assert.equal(listBottomPadding(largerNavHeight, true) - listBottomPadding(tabBarHeight, true), 18);
  assert.ok(listBottomPadding(largerNavHeight, true) > largerNavHeight + listFabGap + listFabSize);
  assert.equal(listBottomPadding(largerNavHeight, false) - listBottomPadding(tabBarHeight, false), 18);
});

test('49dp bottom bar does not consume the clearance for list actions', () => {
  assert.equal(tabBarHeight, 49);
  assert.equal(listBottomPadding(tabBarHeight, true) - tabBarHeight, listFabSize + listFabGap + 4);
  assert.equal(listBottomPadding(tabBarHeight, false) - tabBarHeight, 20);
});
