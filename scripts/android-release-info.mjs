import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { resolveAndroidBuildVersion } from './android-build-version.mjs';

export function androidReleaseInfo(root, tag) {
  const read = name => readFileSync(join(root, name), 'utf8');
  const app = JSON.parse(read('app.json')).expo;
  const pkg = JSON.parse(read('package.json'));
  const lock = JSON.parse(read('package-lock.json'));
  const { version, versionCode } = resolveAndroidBuildVersion(root, app.version, app.android.versionCode);
  if (tag !== 'v' + version || [pkg.version, lock.version, lock.packages?.['']?.version].some(v => v !== version)) {
    throw Error('Android、package.json、锁文件和目标版本不一致');
  }
  const sections = read('CHANGELOG.md').split(/^## /m).filter(s => s.startsWith('[' + tag + '] '));
  const notes = sections[0]?.split(/\r?\n/).slice(1).join('\n').trim();
  if (sections.length !== 1 || !notes) throw Error('缺少唯一且非空的本版说明');
  return { tag, version, versionCode, notes, packageName: app.android.package, name: 'EasyMint-' + tag + '.apk' };
}

export function verifyInstalled(before, after, candidate) {
  if (!before.firstInstallTime || !before.appId || before.firstInstallTime !== after.firstInstallTime ||
      before.appId !== after.appId || before.inode !== after.inode || !before.inode || before.inode === '0') {
    throw Error('无法确认原安装记录和数据目录已保留');
  }
  if (after.version !== candidate.version || after.code !== candidate.versionCode || after.sha !== candidate.sha) {
    throw Error('手机实际版本、安装版本码或 APK 摘要不匹配');
  }
}

export function verifyAsset(release, expected, draft) {
  const [asset] = release.assets;
  if (release.tagName !== expected.tag || release.isDraft !== draft || release.isPrerelease ||
      release.assets.length !== 1 || asset.name !== expected.name || asset.state !== 'uploaded' ||
      asset.digest !== 'sha256:' + expected.sha || asset.size !== expected.size) {
    throw Error('GitHub 版本、发布状态或 APK 文件与真机验收包不匹配');
  }
}

// Keep this list aligned with .github/workflows/android-native.yml.
export function nativeInput(file) {
  return ['modules/android-updater/', 'modules/mibo-link/'].some(prefix => file.startsWith(prefix)) ||
    ['app.json', 'package.json', 'package-lock.json', 'scripts/with-launcher-night-icon.cjs',
      '.github/workflows/android-native.yml'].includes(file);
}
