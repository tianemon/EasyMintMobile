import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, copyFileSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';
import { homedir, tmpdir } from 'node:os';
import { DEFAULT_KEEP_COUNT, pruneOldApks } from './prune-apks.mjs';
import { releaseCertificate } from './android-signing.mjs';
import { resolveAndroidBuildVersion } from './android-build-version.mjs';

// 本仓库即移动端工程根（2026-09-18 起从 EasyMint 主仓库迁出为独立仓库）。
const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const glassLab = args[0] === '--glass-lab';
if (glassLab) args.shift();
if (glassLab && args.some(arg => arg !== '--dry-run')) throw new Error('玻璃联调包不可与内部版本合并。');
const dryRun = args.at(-1) === '--dry-run';
if (dryRun) args.pop();
if (args.length && (args.length !== 2 || args[0] !== '--internal' || args[1].startsWith('-'))) {
  throw new Error('用法：npm run apk -- [--glass-lab | --internal X.Y.Z-dev[.N]|X.Y.Z-rc[.N]] [--dry-run]');
}
const config = JSON.parse(readFileSync(join(projectRoot, 'app.json'), 'utf8')).expo;
if (dryRun) {
  console.log(JSON.stringify(resolveAndroidBuildVersion(projectRoot, config.version, config.android.versionCode, args[1])));
  process.exit(0);
}
const isWindows = process.platform === 'win32';
/**
 * 只构建手机真正用得到的 ABI。
 * 默认 arm64-v8a（所有现代手机）；x86 / x86_64 只给模拟器、armeabi-v7a 是 32 位老设备——
 * 一起编会让原生编译量翻四倍（实测包体 120MB 里 66MB 是这些用不到的架构）。
 * 需要全架构包时：APK_ARCH=armeabi-v7a,arm64-v8a,x86,x86_64 npm run apk
 */
const apkArch = process.env.APK_ARCH ?? 'arm64-v8a';
const apkArchName = apkArch === 'arm64-v8a' ? 'arm64' : apkArch.includes(',') ? 'multi' : apkArch;
if (!apkArch.split(',').every(abi => ['arm64-v8a', 'armeabi-v7a', 'x86', 'x86_64'].includes(abi))) throw new Error('APK_ARCH 含无效 ABI');
const expo = join(projectRoot, 'node_modules', '.bin', isWindows ? 'expo.cmd' : 'expo');
const gradle = join(projectRoot, 'android', isWindows ? 'gradlew.bat' : 'gradlew');
// Expo prebuild 会重建 android/ 并删掉其中的 local.properties，构建机不一定导出 ANDROID_HOME——
// 这里主动探测 SDK 位置并注入环境，避免每次 prebuild 后 Gradle 找不到本机 SDK。
const sdkCandidates = [
  process.env.ANDROID_HOME,
  process.env.ANDROID_SDK_ROOT,
  process.platform === 'darwin' ? join(homedir(), 'Library', 'Android', 'sdk') : undefined,
  process.platform === 'linux' ? join(homedir(), 'Android', 'Sdk') : undefined,
].filter(Boolean);
const androidSdk = sdkCandidates.find((candidate) => existsSync(candidate));
const buildEnv = androidSdk
  ? { ...process.env, ANDROID_HOME: androidSdk, ANDROID_SDK_ROOT: androidSdk }
  : process.env;

function run(command, args, cwd) {
  const result = spawnSync(command, args, { cwd, env: buildEnv, stdio: 'inherit', shell: false });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (!existsSync(expo)) {
  throw new Error('缺少 node_modules，请先执行 npm install。');
}
if (!androidSdk) {
  throw new Error('找不到 Android SDK。请设置 ANDROID_HOME，或安装到系统默认 SDK 目录。');
}

// 本机验收包和公开发行包保持同一证书。其他开发者可显式选择本地调试签名。
const signingMode = process.env.APK_SIGNING ?? 'release';
if (!['release', 'debug'].includes(signingMode)) {
  throw new Error('APK_SIGNING 只能为 release 或 debug');
}
const signingDir = join(homedir(), '.android', 'easymint-release-signing');
const keystore = process.env.EASYMINT_ANDROID_KEYSTORE ?? join(signingDir, 'android-release.p12');
const passwordFile = process.env.EASYMINT_ANDROID_KEYSTORE_PASSWORD_FILE ?? join(signingDir, 'android-release.pass');
const buildToolsDir = join(androidSdk, 'build-tools');
const apksigner = existsSync(buildToolsDir)
  ? readdirSync(buildToolsDir)
    .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
    .map(version => join(buildToolsDir, version, 'lib', 'apksigner.jar'))
    .find(existsSync)
  : undefined;
const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, 'bin', isWindows ? 'java.exe' : 'java') : 'java';
if (signingMode === 'release') {
  if (!existsSync(keystore) || !existsSync(passwordFile)) {
    throw new Error('缺少 EasyMint 正式发布签名凭据。其他开发者可使用 APK_SIGNING=debug 生成调试签名包。');
  }
  if (!apksigner) throw new Error('Android SDK build-tools 中找不到 apksigner。');
}

function exportApk(source, output) {
  if (signingMode === 'debug') {
    console.log('使用 Android 调试签名，仅供独立开发测试。');
    copyFileSync(source, output);
    return;
  }
  const staging = mkdtempSync(join(tmpdir(), 'easymint-signed-apk-'));
  try {
    const signed = join(staging, 'app-release.apk');
    execFileSync(java, [
      '-jar', apksigner, 'sign', '--ks', keystore, '--ks-type', 'PKCS12',
      '--ks-pass', 'file:' + passwordFile, '--out', signed, source,
    ], { env: buildEnv, stdio: 'inherit' });
    const verification = execFileSync(java, ['-jar', apksigner, 'verify', '--print-certs', signed], {
      env: buildEnv, encoding: 'utf8',
    });
    const certificates = Array.from(verification.matchAll(/^(?:Signer #\d+|V3\.0 Signer:) certificate SHA-256 digest: ([a-f0-9]+)\s*$/gmi), match => match[1].toLowerCase());
    if (certificates.length !== 1 || certificates[0] !== releaseCertificate) {
      throw new Error('APK 签名证书与 EasyMint 正式发布证书不一致。');
    }
    copyFileSync(signed, output);
    console.log('已使用并验证 EasyMint 正式发布签名。');
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}

/** 把限定后的 ABI 写进 gradle.properties（expo prebuild 会重置该文件，故每次 prebuild 后重新写） */
function patchGradleProperties() {
  const file = join(projectRoot, 'android', 'gradle.properties');
  const text = readFileSync(file, 'utf8');
  const line = `reactNativeArchitectures=${apkArch}`;
  const next = /^reactNativeArchitectures=.*$/m.test(text)
    ? text.replace(/^reactNativeArchitectures=.*$/m, line)
    : `${text.replace(/\n*$/, '\n')}${line}\n`;
  writeFileSync(file, next);
  console.log(`已限定构建 ABI：${apkArch}`);
}

/**
 * 原生工程与配置和启动图标素材一致时跳过 expo prebuild——
 * prebuild 会重建整个 android/，使 Gradle 增量缓存失效（是重复构建慢的主因）。
 * 两者不一致（改了配置/依赖）或 android/ 不存在时照旧重建。
 */
function ensurePrebuild() {
  const marker = join(projectRoot, 'android', '.prebuild-inputs');
  const inputs = createHash('sha256')
    .update(readFileSync(join(projectRoot, 'app.json')))
    .update(readFileSync(join(projectRoot, 'package.json')))
    .update(readFileSync(join(projectRoot, 'assets/brand/splash-logo.png')))
    .update(readFileSync(join(projectRoot, config.icon)))
    .update(readFileSync(join(projectRoot, config.android.adaptiveIcon.foregroundImage)))
    .update(readFileSync(join(projectRoot, config.android.adaptiveIcon.monochromeImage)))
    .update(readFileSync(join(projectRoot, 'scripts/with-launcher-night-icon.cjs')))
    .digest('hex');
  if (existsSync(marker) && readFileSync(marker, 'utf8').trim() === inputs) {
    console.log('原生工程与配置和启动图标素材一致，跳过 expo prebuild（保留 Gradle 增量）');
    return;
  }
  run(expo, ['prebuild', '--platform', 'android', '--no-install'], projectRoot);
  writeFileSync(marker, inputs);
  patchGradleProperties();
}

ensurePrebuild();
const build = resolveAndroidBuildVersion(projectRoot, config.version, config.android.versionCode, args[1], { reserve: true });
const gradleArgs = ['assembleRelease', '--init-script', join(projectRoot, 'scripts', 'android-paper.init.gradle')];
if (glassLab) gradleArgs.push('-PemGlassLab=true');
if (build.internal) gradleArgs.push(
  '--init-script', join(projectRoot, 'scripts', 'android-internal.init.gradle'),
  '-PeasyMintInternalVersion=' + build.version,
  '-PeasyMintBaseVersionCode=' + build.versionCode,
);
run(gradle, gradleArgs, join(projectRoot, 'android'));

const source = join(projectRoot, 'android', 'app', 'build', 'outputs', 'apk', 'release', 'app-release.apk');
if (!existsSync(source)) throw new Error(`Gradle 构建完成，但没有找到 APK：${source}`);

const now = new Date();
const pad = (value, width = 2) => String(value).padStart(width, '0');
// 命名：EasyMint-yyyyMMddHHmmss.apk（时间取到秒，同一秒内不会产生两个包）
const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`;
const outputDir = glassLab ? join(projectRoot, 'apk', 'glass-lab') : build.internal ? join(projectRoot, 'apk', 'internal') : join(projectRoot, 'apk');
const officialOutput = process.env.EASYMINT_RELEASE_APK;
if (officialOutput && (glassLab || build.internal || signingMode !== 'release')) {
  throw Error('正式发布路径只接受正式版和正式签名');
}
const output = officialOutput || join(outputDir, `EasyMint-${glassLab ? 'glass-lab-' : ''}${build.internal ? 'android-' + apkArchName + '-' + build.version : stamp}.apk`);
mkdirSync(dirname(output), { recursive: true });
exportApk(source, output);

// 新包落盘后才清理旧包——构建失败时不动已有产物。
const pruned = officialOutput ? [] : pruneOldApks(outputDir, DEFAULT_KEEP_COUNT);

const sha256 = createHash('sha256').update(readFileSync(output)).digest('hex');
console.log(`\nAPK: ${output}`);
console.log(`SHA-256: ${sha256}`);
if (pruned.length > 0) console.log(`已清理旧包 ${pruned.length} 个（保留最近 ${DEFAULT_KEEP_COUNT} 个）：${pruned.join(', ')}`);
