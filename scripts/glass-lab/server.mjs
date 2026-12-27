import { createServer } from 'node:http';
import { connect } from 'node:net';
import { execFile, execFileSync } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { settings, defaultProbe, validateProbe, scopedProfiles } from './settings.mjs';

const read = (path) => readFileSync(new URL(path, import.meta.url));
const schema = JSON.parse(read('../../modules/mint-lens/android/src/main/assets/mint-lab.json'));
const { baseline, validate, wire, read: importProfile } = settings(schema);
const sdk =
  process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || join(homedir(), 'Library', 'Android', 'sdk');
const tool = join(sdk, 'platform-tools', process.platform === 'win32' ? 'adb.exe' : 'adb');
const adb = existsSync(tool) ? tool : 'adb';
const run = promisify(execFile);
const list = execFileSync(adb, ['devices'], { encoding: 'utf8' })
  .split(/\r?\n/)
  .filter((s) => /\sdevice$/.test(s))
  .map((s) => s.split(/\s/)[0]);
const serial = process.argv[2] || process.env.ANDROID_SERIAL || (list.length === 1 ? list[0] : '');
if (!serial) throw Error('请连接一台手机，或在命令后指定 adb 设备序列号。');
const address = '127.0.0.1',
  port = Number(process.env.GLASS_PORT || 17886);
const origin = 'http://' + address + ':' + port;
let profiles = process.env.GLASS_INITIAL
    ? importProfile(JSON.parse(readFileSync(process.env.GLASS_INITIAL, 'utf8')))
    : structuredClone(baseline),
  id = randomUUID(),
  forward = '',
  socket = null,
  stopping = false;
let probe = process.env.GLASS_PROBE ? validateProbe(JSON.parse(process.env.GLASS_PROBE)) : { ...defaultProbe };
let comparison = null;
let state = { connected: false },
  busy = false,
  buffer = '',
  lastFrame = '',
  timer;
const status = () => ({ ...state, target: id, connected: state.connected && !!socket?.writable });
function send() {
  if (!socket?.writable || busy || socket.connecting) return;
  clearTimeout(timer);
  const update = lastFrame !== id || state.id !== id;
  // Comparison is a temporary output override. Reloads and exports retain the edits.
  const output = comparison === null ? profiles : scopedProfiles(profiles, baseline, comparison);
  const payload = Buffer.from(
    JSON.stringify({ id, profiles: update ? wire(output) : undefined, probe: update ? probe : undefined }),
  );
  const head = Buffer.alloc(4);
  head.writeUInt32BE(payload.length);
  busy = true;
  lastFrame = id;
  socket.write(Buffer.concat([head, payload]));
}
async function reconnect() {
  if (stopping) return;
  try {
    if (!forward) {
      const { stdout } = await run(adb, ['-s', serial, 'forward', 'tcp:0', 'localabstract:em.mintlens.tune.v1'], {
        timeout: 4000,
      });
      if (!/^\d+$/.test(stdout.trim())) throw Error('ADB 转发失败');
      forward = stdout.trim();
    }
    if (stopping) return;
    const s = (socket = connect({ host: address, port: Number(forward) }));
    buffer = '';
    busy = false;
    lastFrame = '';
    s.setNoDelay(true);
    s.setTimeout(4200, () => s.destroy());
    s.once('connect', send);
    s.on('data', (chunk) => {
      buffer += chunk.toString();
      if (buffer.length > 4096) return s.destroy();
      const e = buffer.indexOf('\n');
      if (e < 0) return;
      let reply;
      try {
        reply = JSON.parse(buffer.slice(0, e));
      } catch {
        return s.destroy();
      }
      if (!Number.isInteger(reply.revision)) return s.destroy();
      buffer = buffer.slice(e + 1);
      busy = false;
      state = {
        connected: true,
        id: reply.id,
        theme: reply.theme,
        appliedProbe: reply.probe,
        visible: reply.visible,
        rendered: reply.rendered,
        revision: reply.revision,
        error: reply.error,
      };
      if (lastFrame !== id) send();
      else timer = setTimeout(send, reply.rendered < reply.visible ? 90 : 950);
    });
    s.on('error', () => s.destroy());
    s.once('close', async () => {
      clearTimeout(timer);
      socket = null;
      busy = false;
      state = { connected: false };
      if (stopping) return;
      const old = forward;
      forward = '';
      try {
        await run(adb, ['-s', serial, 'forward', '--remove', 'tcp:' + old], { timeout: 1500 });
      } catch {}
      setTimeout(reconnect, 1800);
    });
  } catch {
    setTimeout(reconnect, 2000);
  }
}
const files = new Map([
  ['/', ['text/html', 'index.html']],
  ['/client.mjs', ['text/javascript', 'client.mjs']],
  ['/settings.mjs', ['text/javascript', 'settings.mjs']],
  ['/lab.css', ['text/css', 'lab.css']],
]);
const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'",
  );
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  const json = (data, code = 200) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(data));
  };
  if (req.headers.host !== address + ':' + port || (req.headers.origin && req.headers.origin !== origin))
    return json({}, 403);
  try {
    if (req.method === 'GET') {
      if (req.url === '/state') return json({ schema, profiles, probe, comparison, ...status() });
      if (req.url === '/status') return json(status());
      const item = files.get(req.url);
      if (!item) return json({}, 404);
      const body = read(item[1]);
      res.writeHead(200, { 'Content-Type': item[0] + '; charset=utf-8' });
      res.end(body);
      return;
    }
    if (
      req.method !== 'POST' ||
      req.url !== '/apply' ||
      req.headers.origin !== origin ||
      req.headers['content-type'] !== 'application/json'
    )
      return json({}, 403);
    let raw = '';
    for await (const part of req) {
      raw += part;
      if (raw.length > 16384) return json({}, 413);
    }
    const data = JSON.parse(raw);
    if (data.previous !== id) return json({ error: '另一页更新了参数，请刷新' }, 409);
    const scope = data.scope ?? 2;
    const next = scopedProfiles(profiles, validate(data.profiles), scope);
    const preview = data.compare ?? null;
    if (preview !== null && ![0,1,2].includes(preview)) return json({},400);
    const geometry = data.probe === undefined ? probe : validateProbe(data.probe);
    if (comparison !== preview || JSON.stringify(next) !== JSON.stringify(profiles) || JSON.stringify(geometry) !== JSON.stringify(probe)) {
      comparison = preview;
      probe = geometry;
      profiles = next;
      id = randomUUID();
      send();
    }
    json(status());
  } catch (e) {
    json({ error: e.message }, 400);
  }
});
function stop() {
  stopping = true;
  clearTimeout(timer);
  socket?.destroy();
  server.close();
  if (forward)
    try {
      execFileSync(adb, ['-s', serial, 'forward', '--remove', 'tcp:' + forward], { timeout: 2000 });
    } catch {}
  process.exit(0);
}
process.once('SIGTERM', stop);
process.once('SIGINT', stop);
server.listen(port, address, () => {
  console.log(origin);
  reconnect();
});
