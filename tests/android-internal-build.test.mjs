import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resolveAndroidBuildVersion as build } from '../scripts/android-build-version.mjs';

test('Android stable and local channels share base versionCode without rewriting public metadata', t => {
  const dir = mkdtempSync(join(tmpdir(), 'em-android-version-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const stable = { version: '0.4.0', versionCode: 6, internal: false };
  assert.deepEqual(build(dir, '0.4.0', 6), stable);
  assert.deepEqual(build(dir, '0.4.0', 6, '0.4.1-dev'), { version: '0.4.1-dev.1', versionCode: 6, internal: true });
  assert.equal(existsSync(join(dir, '.easymint')), false);
  assert.equal(build(dir, '0.4.0', 6, '0.4.1-dev', { reserve: true }).version, '0.4.1-dev.1');
  assert.equal(build(dir, '0.4.0', 6, '0.4.1-rc', { reserve: true }).version, '0.4.1-rc.1');
  assert.equal(build(dir, '0.4.0', 6, '0.4.1-dev', { reserve: true }).version, '0.4.1-dev.2');
  assert.throws(() => build(dir, '0.4.0', 6, '0.4.1-dev.2'), /已使用/);
  assert.throws(() => build(dir, '0.4.0', 6, '0.3.9-rc'), /不能低于/);
  assert.throws(() => build(dir, '0.4.0', 6, '0.4.1-alpha.1'), /内测版本/);
  assert.deepEqual(build(dir, '0.4.0', 6), stable);
});
