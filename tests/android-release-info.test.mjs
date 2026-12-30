import { strict as assert } from 'node:assert';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { androidReleaseInfo, nativeInput, verifyAsset, verifyInstalled } from '../scripts/android-release-info.mjs';

test('validates the tag against all four version sources and selects just its changelog', t => {
  const root = mkdtempSync(join(tmpdir(), 'mobile-notes-'));
  t.after(() => rmSync(root, {recursive:true,force:true}));
  const candidate = { version: '0.5.0' };
  const put = (name, data) => writeFileSync(join(root, name), JSON.stringify(data));
  put('app.json', {expo: {...candidate, android: { versionCode: 11, package: 'com.easymint.mobile' }}});
  put('package.json', candidate);
  put('package-lock.json', {...candidate, packages: {'': candidate}});
  const body = '## [v0.5.0] — 资料库\r\n\r\n### 新增\r\n手机\r\n';
  const info = () => androidReleaseInfo(root, 'v0.5.0');
  writeFileSync(join(root,'CHANGELOG.md'), '## [v0.5.01] — 其他\n不要选我\n' + body + '## [v0.4.4] — 之前\n旧版');
  assert.equal(info().notes, '### 新增\n手机');
  assert.equal(info().name, 'EasyMint-v0.5.0.apk');
  assert.throws(() => androidReleaseInfo(root,'v0.5.1'), /不一致/);
  for (const invalid of ['## [v0.5.0] — empty\n', body + body]) {
    writeFileSync(join(root,'CHANGELOG.md'), invalid);
    assert.throws(info, /说明/);
  }
  writeFileSync(join(root,'CHANGELOG.md'), body);
  put('package-lock.json', {...candidate, packages: {'': {version: '0.4.4'}}});
  assert.throws(info, /不一致/);
});

test('requires the tested upgrade to retain its install identity and match the exact candidate', () => {
  const old = { appId:'10281', firstInstallTime:'2026-12-24', inode:'123', version:'0.4.4', code:10, sha:'old' };
  const current = { ...old, version:'0.5.0', code:11, sha:'accepted' };
  const expected = { version:'0.5.0', versionCode:11, sha:'accepted' };
  verifyInstalled(old,current,expected);
  for (const key of ['appId','firstInstallTime','inode','version','code','sha']) {
    assert.throws(() => verifyInstalled(old,{...current,[key]:'changed'},expected));
    assert.throws(() => verifyInstalled(old,{...current,[key]:undefined},expected));
  }
});

test('blocks public or mismatched drafts, extra APKs and stale GitHub digests', () => {
  const wanted = {name:'EasyMint-v0.5.0.apk',tag:'v0.5.0',size:10,sha:'a'.repeat(64)};
  const asset = {name:wanted.name,size:10,digest:'sha256:'+wanted.sha,state:'uploaded'};
  const draft = {tagName:wanted.tag,isDraft:true,isPrerelease:false,assets:[asset]};
  verifyAsset(draft,wanted,true);
  verifyAsset({...draft,isDraft:false},wanted,false);
  for (const invalid of [{isDraft:false},{isPrerelease:true},{tagName:'v0.4.4'}, {assets:[]},
    {assets:[asset,asset]}, {assets:[{...asset,name:'debug.apk'}]}, {assets:[{...asset,digest:'sha256:'+'b'.repeat(64)}]}]) {
    assert.throws(() => verifyAsset({...draft,...invalid},wanted,true));
  }
});

test('native CI reuse covers exactly the paths that schedule JVM checks', () => {
  const samples = ['modules/android-updater/android/src/Updater.kt','modules/mibo-link/index.ts',
    'app.json','package.json','package-lock.json','scripts/with-launcher-night-icon.cjs','.github/workflows/android-native.yml'];
  for (const file of samples) assert.equal(nativeInput(file),true);
  for (const file of ['README.md','src/screens/MiBoPaper.tsx']) assert.equal(nativeInput(file),false);
});
