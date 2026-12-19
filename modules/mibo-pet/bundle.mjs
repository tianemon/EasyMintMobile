import { build } from 'esbuild';
import { copyFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const output = join(process.argv[2], 'em-pet');
await build({
  entryPoints: [join(root, 'stage.mjs')], outfile: join(output, 'stage.js'),
  bundle: true, minify: true, format: 'iife', target: 'chrome90', platform: 'browser',
});
await copyFile(join(root, '../../node_modules/three/LICENSE'), join(output, 'THREE-LICENSE.txt'));
