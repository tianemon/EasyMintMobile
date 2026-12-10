import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import test from 'node:test';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const require = createRequire(import.meta.url);
const expo = dirname(require.resolve('expo/package.json'));

// Run the pinned Expo serializer rather than Node's different FormData implementation.
function loadTs(file, imports = {}, globals = {}) {
  const code = ts.transpileModule(readFileSync(file, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  runInNewContext(code, {
    exports, require(name) {
      if (Object.hasOwn(imports, name)) return imports[name];
      throw new Error('Unexpected dependency: ' + name);
    },
    ...globals,
  }, { filename: file });
  return exports;
}

test('phone speech reaches Expo multipart serialization as file bytes, not an RN URI dictionary', async () => {
  const fileUri = 'file:///fixture/mibo.wav';
  const wav = new TextEncoder().encode('RIFF-fixture-WAVE');
  class RNFormData { _parts = []; }
  class ExpoFileFixture {
    name = 'mibo.wav';
    type = 'audio/wav';
    constructor(uri) { assert.equal(uri, fileUri); }
    async bytes() { return wav; }
  }
  const { installFormDataPatch } = loadTs(resolve(expo, 'src/winter/FormData.ts'), {}, { Blob });
  installFormDataPatch(RNFormData);
  const { convertFormDataAsync } = loadTs(resolve(expo, 'src/winter/fetch/convertFormData.ts'), {
    '../../utils/blobUtils': { blobToArrayBufferAsync: (blob) => blob.arrayBuffer() },
  }, { Blob, TextEncoder, Uint8Array });
  const incompatible = new RNFormData();
  incompatible.append('file', { uri: fileUri, type: 'audio/wav', name: 'mibo.wav' });
  await assert.rejects(convertFormDataAsync(incompatible, 'fixture-boundary'), /Unsupported FormDataPart implementation/);

  const { transcribeRecording } = loadTs(resolve(import.meta.dirname, '../src/voice/voice-input.ts'), {
    'expo-audio': {},
    'expo-file-system': { File: ExpoFileFixture },
    'expo-file-system/legacy': {},
    '../../modules/voice-recorder': {},
    '../security/voice-key-store': { loadVoiceKey: async () => 'placeholder' },
    'expo/fetch': { fetch: async (url, options) => {
      assert.equal(url, 'https://api.deepseek.com/v1/tools/asr');
      assert.equal(options.headers.Authorization, 'Bearer placeholder');
      assert.equal(options.headers['Content-Type'], undefined);
      const { body } = await convertFormDataAsync(options.body, 'fixture-boundary');
      const form = new TextDecoder().decode(body);
      assert.match(form, /name="file"; filename="mibo\.wav"\r\ncontent-type: audio\/wav/);
      assert.match(form, /\r\n\r\nRIFF-fixture-WAVE\r\n--fixture-boundary--/);
      return { ok: true, json: async () => ({ text: ' 转写草稿 ' }) };
    } },
  }, { FormData: RNFormData, AbortController, setTimeout, clearTimeout });
  assert.equal(await transcribeRecording({ uri: fileUri, bytes: wav.length, seconds: 1 }), '转写草稿');
});
