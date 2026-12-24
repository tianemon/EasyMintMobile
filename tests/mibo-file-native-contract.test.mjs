import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const native=readFileSync(new URL('../modules/mibo-link/android/src/main/java/expo/modules/mibolink/MiBoLinkModule.kt',import.meta.url),'utf8');
test('rejecting a second save never clears the first document-picker promise',()=>{
  const save=native.slice(native.indexOf('AsyncFunction("saveDownloadedFile")'),native.indexOf('OnActivityResult'));
  const busy=save.slice(save.indexOf('if(savePending!=null)'),save.indexOf('try {'));
  assert.match(busy,/promise.reject/);
  assert.match(busy,/return@AsyncFunction/);
  assert.doesNotMatch(busy,/savePending=null/);
});
test('native file download pins its selected host and checks bytes without redirects or base64 buffering',()=>{
  const download=native.slice(native.indexOf('AsyncFunction("download")'),native.indexOf('AsyncFunction("connect")'));
  assert.match(download,/clientFor\(fingerprint\)/);
  assert.match(download,/followRedirects\(false\)\.followSslRedirects\(false\)/);
  assert.match(download,/byteStream\(\)/);
  assert.match(download,/total\s*>\s*size\.toLong\(\)/);
  assert.match(download,/readTimeout\(60, TimeUnit\.SECONDS\)/);
  assert.doesNotMatch(download,/20\s*\*\s*1024\s*\*\s*1024|call\.timeout\(\)/);
  assert.match(download,/total!=size.toLong\(\) \|\| hash!=sha256/);
  assert.match(download,/file.delete\(\)/);
});
