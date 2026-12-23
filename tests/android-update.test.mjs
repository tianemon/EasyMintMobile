import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchAndroidUpdate, latestReleaseApi, newerAndroidApk } from '../src/updates/android-release.ts';
const url = 'https://github.com/tianemon/EasyMintMobile/releases/download/v0.10.0/EasyMint-v0.10.0.apk';
const digest = 'a'.repeat(64);
const asset = { digest: 'sha256:' + digest, name: 'EasyMint-v0.10.0.apk', size: 1024, state: 'uploaded', browser_download_url: url };
const release = { tag_name: 'v0.10.0', prerelease: false, draft: false, assets: [asset] };

test('offers only a numerically newer version of the installed client', () => {
  assert.deepEqual(newerAndroidApk('0.9.12', release), { version: '0.10.0', url, size: 1024, sha256: digest });
  for (const installed of ['0.10.0','0.11.0','1.0.0','junk','0.01.1',null]) assert.equal(newerAndroidApk(installed, release), null);
});
test('requires stable release metadata and a real APK on the original repository', () => {
  for (const change of [{ draft: true }, { prerelease: true }, {tag_name: 'v0.10.0-beta.2'}, {tag_name: 'v../main'}, {assets: []}]) {
    assert.equal(newerAndroidApk('0.1.0', {...release, ...change}), null);
  }
  for (const change of [{size: 0}, {size: -1}, {state: 'new'}, {name: 'debug.apk'}, {browser_download_url: url.replace('tianemon', 'other')}, {browser_download_url: url+'?redirect=1'}]) {
    assert.equal(newerAndroidApk('0.1.0', {...release, assets: [{...asset,...change}]}), null);
  }
});
test('checks only official metadata without fetching APK and tolerates offline, API and decoding failures', async () => {
  const signal = new AbortController().signal;
  const result = await fetchAndroidUpdate('0.3.0', async (input, init) => {
    assert.equal(input, latestReleaseApi); assert.equal(init.signal, signal);
    return {ok: true, json: async () => release};
  }, signal);
  assert.equal(result.url,url);
  for (const request of [async () => {throw Error('offline')}, async () => ({ok:false}), async () => ({ok:true,json:async()=>{throw Error('invalid')}})]) {
    assert.equal(await fetchAndroidUpdate('0.3.0',request,signal),undefined);
  }
});

test('a manual check never reports current for an invalid API response or a missing or wrong package', async () => {
  const check = (data, endpoint = latestReleaseApi) => fetchAndroidUpdate('0.3.0',
    async () => ({ ok: true, url: endpoint, json: async () => data }), new AbortController().signal);
  assert.equal(await check({ ...release, tag_name: 'v0.3.0' }), null);
  assert.equal(await check({ ...release, tag_name: 'v0.2.99' }), null);
  assert.equal(await check(release, latestReleaseApi.replace('EasyMintMobile', 'EasyMint')), undefined);
  for (const data of [null, {}, { ...release, draft: true }, { ...release, prerelease: true }, { ...release, assets: [] },
    ...['EasyMint-v0.10.0-x86.apk', 'EasyMint-v0.10.0.exe', 'EasyMint-v0.10.0.apk.sig'].map(name =>
      ({ ...release, assets: [{ ...asset, name, browser_download_url: url.replace(asset.name, name) }] })),
  ]) assert.equal(await check(data), undefined);
});

test('internal, malformed and missing native versions never call the public update feed', async () => {
  const request = () => assert.fail('must not request public metadata');
  for (const version of ['0.4.1-dev.1', '0.4.1-rc.2', 'not-a-version', null]) {
    assert.equal(await fetchAndroidUpdate(version, request, new AbortController().signal), undefined);
  }
});

test('carries the official APK digest and notes into the downloader, with a browser fallback for missing digests', () => {
  const checked = newerAndroidApk('0.9.12', {...release, body: 'Release notes'});
  assert.equal(checked.sha256, digest);
  assert.equal(checked.notes, 'Release notes');
  assert.equal(newerAndroidApk('0.9.12', {...release, assets: [{...asset, digest: 'sha256:wrong'}]}).sha256, null);
});
