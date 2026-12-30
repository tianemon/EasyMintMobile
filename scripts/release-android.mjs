// The release key stays on the maintainer's machine. The only distributable
// asset is the exact APK installed over the previous public version.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, mkdirSync, statSync, writeFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { androidReleaseInfo, verifyAsset, verifyInstalled, nativeInput } from './android-release-info.mjs';
import { releaseCertificate } from './android-signing.mjs';

const { values } = parseArgs({ options: {
  tag: { type: 'string' }, device: { type: 'string' }, publish: { type: 'boolean' },
  'check-only': { type: 'boolean' }, apk: { type: 'string' }, resume: { type: 'boolean' },
}});
const root = process.cwd();
const candidate = androidReleaseInfo(root, values.tag);
const { tag, packageName, name, version, versionCode, notes } = candidate;
const run = (cmd, ...args) => execFileSync(cmd, args, { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }).trim();
const git = (...args) => run('git', ...args);
const sha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex');
const commit = git('rev-parse', 'HEAD');
const gh = (...args) => run('gh', ...args);
function assertCandidate() {
  if (git('status', '--porcelain', '--untracked-files=all') || git('rev-parse', 'HEAD') !== commit ||
      git('branch', '--show-current') !== 'main' || git('ls-remote', 'origin', 'refs/heads/main').split(/\s/)[0] !== commit) {
    throw Error('正式发布要求本机 main 干净且与远程候选提交一致');
  }
}
function branchCI() {
  for (const workflow of ['ci.yml', 'android-native.yml']) {
    const runs = JSON.parse(gh('run', 'list', '--workflow', workflow, '--branch', 'main',
      '--limit', '20', '--json', 'headSha,conclusion,event,url,databaseId'));
    const [latest] = runs.filter(item => item.event === 'push' || item.event === 'workflow_dispatch')
      .sort((a, b) => b.databaseId - a.databaseId);
    if (latest?.conclusion !== 'success') throw Error('请先通过 ' + workflow + '：' + (latest?.url || '当前分支缺少记录'));
    if (latest.headSha === commit) continue;
    // A JS-only fix after prebuild can legitimately have no native job.
    git('merge-base', '--is-ancestor', latest.headSha, commit);
    const changed = git('diff', '--no-renames', '--name-only', '-z', latest.headSha, commit).split('\0').filter(Boolean);
    const inputs = workflow === 'ci.yml' ? changed.filter(f => !f.endsWith('.md')) : changed.filter(nativeInput);
    if (inputs.length) throw Error(workflow + ' 尚未验证 ' + inputs[0] + '，请在 main 手动补跑');
  }
}

function androidTools() {
  const sdk = [process.env.ANDROID_HOME, process.env.ANDROID_SDK_ROOT,join(homedir(),'Library/Android/sdk'),join(homedir(),'Android/Sdk')].find(s=>s && existsSync(join(s,'build-tools')));
  if (!sdk) throw Error('缺少 Android SDK');
  const tools = readdirSync(join(sdk,'build-tools')).sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}))
    .map(v=>join(sdk,'build-tools',v)).find(p=>existsSync(join(p,'lib','apksigner.jar')) && existsSync(join(p,'aapt')));
  if (!tools) throw Error('需要 aapt 和 apksigner');
  const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME,'bin','java') : 'java';
  return { sdk, tools, java };
}

function apkInfo(file, tools, java) {
  const output = run(join(tools, 'aapt'), 'dump', 'badging', file);
  const field = key => output.match(new RegExp("^package: .*?\\b" + key + "='([^']+)'", 'm'))?.[1];
  const cert = run(java,'-jar', join(tools,'lib','apksigner.jar'),'verify','--print-certs',file);
  const fingerprints = [...cert.matchAll(/^(?:Signer #\d+|V3\.0 Signer:) certificate SHA-256 digest: ([a-f0-9]+)\s*$/gmi)];
  if (fingerprints.length !== 1 || fingerprints[0][1] !== releaseCertificate || field('name') !== packageName ||
      !/^native-code: 'arm64-v8a'\s*$/m.test(output)) throw Error('请核对 APK 包名、ABI 和正式签名');
  return { version: field('versionName'), versionCode: Number(field('versionCode')), sha: sha256(file), size: statSync(file).size };
}

function phone(serial, sdk) {
  const adb = (...args) => run(join(sdk,'platform-tools','adb'), '-s', serial, ...args);
  function installed() {
    const dump = adb('shell','dumpsys','package',packageName);
    const path = adb('shell','pm','path',packageName).match(/^package:(\/data\/app\/[A-Za-z0-9_+=~./-]+\/base\.apk)$/m)?.[1];
    if (!path) throw Error('验收机需已安装旧版');
    const user = dump.split(/User 0:/)[1]?.split(/User \d+:/)[0] ?? '';
    return {
      sha: adb('shell','sha256sum',path).split(/\s/)[0],
      firstInstallTime: user.match(/firstInstallTime=([^\n\r]+)/)?.[1]?.trim(),
      appId: dump.match(/\b(?:appId|userId)=(\d+)/)?.[1],
      inode: user.match(/ceDataInode=(\d+)/)?.[1],
      version: dump.match(/versionName=([^\s]+)/)?.[1],
      code: Number(dump.match(/versionCode=(\d+)/)?.[1]),
    };
  }
  function launch() {
    const status = adb('shell','am','start','-W','-n',packageName+'/.MainActivity');
    if (!/Status: ok/.test(status)) throw Error('启动验收失败');
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 3000);
    if (!adb('shell','pidof',packageName) || !adb('shell','dumpsys','activity','activities').split('\n')
      .some(s => /topResumedActivity[=:]|mResumedActivity[=:]/.test(s) && s.includes(packageName+'/'))) throw Error('应用未进入前台');
  }
  function install(file) {
    if (!/^Success\s*$/m.test(adb('install','-r',file))) throw Error('覆盖安装未成功');
  }
  return { installed, launch, install };
}

async function main() {
  console.log('Android', tag, versionCode, name, commit.slice(0,8));
  if (values.apk && !values['check-only']) throw Error('仅 --check-only 接受本地文件');
  if (values['check-only']) {
    if (values.publish || values.resume || values.device) throw Error('--check-only 不能同时安装或发布');
    if (values.apk) {
      const { tools, java } = androidTools();
      const info = apkInfo(resolve(values.apk), tools, java);
      if (info.version !== version || info.versionCode !== versionCode) throw Error('APK 版本不匹配');
      console.log('正式签名、包名、ABI 和版本核验通过', info.sha);
    }
    return;
  }
  if (!values.publish || !values.device || values.device.startsWith('-')) throw Error('正式发版需显式传 --publish 和 --device 测试机序列号');
  const repo = gh('repo','view','--json','nameWithOwner','--jq','.nameWithOwner');
  const origin = git('remote','get-url','--push','origin').toLowerCase().replace(/\.git$/, '');
  if (!['git@github.com:', 'https://github.com/', 'ssh://git@github.com/'].some(prefix =>
    origin === prefix + repo.toLowerCase())) throw Error('origin 推送地址与 GitHub 目标不一致');
  if (repo.toLowerCase() !== 'tianemon/easymintmobile') throw Error('目标仓库不匹配');
  assertCandidate();
  branchCI();
  const ref = 'refs/tags/' + tag;
  const remote = () => git('ls-remote','--refs','origin',ref).split(/\s/)[0];
  const existing = remote();
  if (existing && (!values.resume || existing !== commit)) throw Error('目标标签已存在，请核对候选');
  const published = JSON.parse(gh('api','repos/'+repo+'/releases/latest'));
  if (!/^v\d+\.\d+\.\d+$/.test(published.tag_name) || published.draft || published.prerelease) throw Error('上版正式版本无效');
  const oldTag = published.tag_name, prior = published.assets.find(a=>a.name==='EasyMint-'+oldTag+'.apk');
  if (!prior?.digest || prior.state !== 'uploaded') throw Error('找不到上一正式版的可信文件摘要');
  if (version.localeCompare(oldTag.slice(1), 'en', { numeric: true }) <= 0) throw Error('正式版本必须高于当前公开版本');
  const { sdk, tools, java } = androidTools();
  const dir = resolve('apk','release',tag,commit);
  const apk = join(dir, name), receipt = join(dir,'accepted.json'), body = join(dir,'notes.md');
  mkdirSync(dir,{recursive:true});
  const device = phone(values.device,sdk);
  if (!values.resume) {
    const old = join(dir,prior.name);
    if (!existsSync(old) || 'sha256:'+sha256(old)!==prior.digest) {
      gh('release','download',oldTag,'-p',prior.name,'-O',old,'--clobber');
    }
    const baseline = apkInfo(old,tools,java);
    if ('sha256:'+baseline.sha !== prior.digest || 'v'+baseline.version !== oldTag || versionCode <= baseline.versionCode) throw Error('旧版正式包或安装版本码不匹配');
    if (device.installed().sha !== baseline.sha) throw Error('请在指定验收机上准备好 '+oldTag+' 原版 APK（'+old+'），不要卸载或清数据');
    execFileSync(process.execPath,['scripts/build-apk.mjs'],{stdio:'inherit',env:{...process.env,APK_SIGNING:'release',APK_ARCH:'arm64-v8a',EASYMINT_RELEASE_APK:apk}});
    const built = apkInfo(apk,tools,java);
    if (built.version !== version || built.versionCode !== versionCode) throw Error('APK 版本不匹配');
    assertCandidate();
    const before = device.installed();
    if (before.sha !== baseline.sha || before.version !== baseline.version) throw Error('验收机版本已变化');
    if (!before.inode || before.inode === '0' || !before.firstInstallTime || !before.appId) throw Error('请先解锁验收机并核对安装记录');
    device.launch();
    if (device.installed().sha !== baseline.sha) throw Error('旧版启动后安装包已改变');
    device.install(apk);
    const after = device.installed();
    verifyInstalled(before,after,built);
    device.launch();
    writeFileSync(receipt,JSON.stringify({commit,tag,from:oldTag,sha:built.sha}));
  }
  const accepted = JSON.parse(readFileSync(receipt,'utf8'));
  const built = apkInfo(apk,tools,java);
  if (accepted.commit !== commit || accepted.tag !== tag || accepted.from !== oldTag || accepted.sha !== built.sha ||
      built.version !== version || built.versionCode !== versionCode) throw Error('候选或真机验收记录已变动');
  assertCandidate();
  const view = () => JSON.parse(gh('release','view',tag,'--json','tagName,targetCommitish,isDraft,isPrerelease,assets,url'));
  const priorDraft = gh('api','--paginate','repos/'+repo+'/releases','--jq','.[]|select(.tag_name=="'+tag+'")|@json');
  if (priorDraft) {
    const r = JSON.parse(priorDraft);
    if (!values.resume || !r.draft || r.target_commitish !== commit || r.prerelease) throw Error('已存在其他发行记录');
  } else {
    writeFileSync(body,notes+'\n');
    gh('release','create',tag,'--draft','--target',commit,'--title',tag,'--notes-file',body);
  }
  const draft = view();
  if (!draft.isDraft || draft.isPrerelease || draft.tagName !== tag || draft.targetCommitish !== commit) throw Error('草稿来源不符');
  gh('release','upload',tag,apk,'--clobber');
  const expected = {...candidate,...built};
  const uploaded = view();
  verifyAsset(uploaded,expected,true);
  if (uploaded.targetCommitish !== commit) throw Error('草稿提交已变动');
  assertCandidate();
  if (!remote()) {
    const tagged = git('tag','-l',tag);
    if (tagged && git('rev-parse',tag+'^{commit}') !== commit) throw Error('本地标签冲突');
    if (!tagged) git('tag',tag,commit);
    git('-c','push.followTags=false','push','origin',ref+':'+ref);
  }
  if (remote() !== commit) throw Error('远端标签不匹配');
  assertCandidate();
  gh('release','edit',tag,'--draft=false','--latest');
  const live = view();
  verifyAsset(live,expected,false);
  console.log(live.url, name, built.sha);
}
await main();
