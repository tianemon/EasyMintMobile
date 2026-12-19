import { existsSync, mkdirSync, readFileSync, writeFileSync, renameSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

const stablePattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const channelPattern = /^((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))-(dev|rc)(?:\.([1-9]\d*))?$/;

export function resolveAndroidBuildVersion(root, version, versionCode, requested, { reserve = false } = {}) {
  if (!stablePattern.test(version) || !Number.isSafeInteger(versionCode) || versionCode <= 0) {
    throw new Error('app.json 必须提供正式版本和有效的 Android versionCode');
  }
  if (requested === undefined) return { version, versionCode, internal: false };
  const match = channelPattern.exec(requested);
  if (!match) throw new Error('内测版本使用 X.Y.Z-dev[.N] 或 X.Y.Z-rc[.N]');
  const [, target, channel, manual] = match;
  const current = version.split('.').map(Number);
  const targetParts = target.split('.').map(Number);
  if (![...current, ...targetParts].every(Number.isSafeInteger) ||
      (targetParts.map((part, i) => part - current[i]).find(x => x !== 0) ?? 0) < 0) {
    throw new Error('内测目标版本不能低于 app.json 正式版本');
  }

  const dir = join(root, '.easymint');
  const path = join(dir, 'android-internal-builds.json');
  const lock = path + '.lock';
  if (reserve) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(lock, '', { flag: 'wx', mode: 0o600 });
  }
  let committed = false;
  try {
    const counters = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : {};
    if (!counters || typeof counters !== 'object' || Array.isArray(counters)) throw new Error('安卓内测编号记录无效');
    const key = `${target}-${channel}`;
    const prev = counters[key] ?? 0;
    if (!Number.isSafeInteger(prev) || prev < 0) throw new Error('安卓内测编号记录无效');
    const next = manual === undefined ? prev + 1 : Number(manual);
    if (!Number.isSafeInteger(next) || next <= prev) throw new Error('该编号已使用，请指定更大的编号或让脚本自动递增');
    if (reserve) {
      counters[key] = next;
      writeFileSync(lock, JSON.stringify(counters, null, 2) + '\n');
      renameSync(lock, path);
      committed = true;
    }
    return { version: `${key}.${next}`, versionCode, internal: true };
  } finally {
    if (reserve && !committed) unlinkSync(lock);
  }
}
