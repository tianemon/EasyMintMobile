// Only accept our signed APK's canonical release asset, never a URL from release notes.
export const latestReleaseApi = 'https://api.github.com/repos/tianemon/EasyMintMobile/releases/latest';
const repo = 'https://github.com/tianemon/EasyMintMobile';
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
function parts(value: string) {
  if (!versionPattern.test(value)) return null;
  const numbers = value.split('.').map(Number);
  return numbers.every(Number.isSafeInteger) ? numbers : null;
}
export function canCheckAndroidStableUpdate(version: string | null | undefined): boolean {
  return !!version && parts(version) !== null;
}
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;

export type AndroidUpdate = { version: string; url: string };

// null = successfully checked and no upgrade; undefined = no trustworthy answer.
function releaseResult(installed: string | null, release: unknown): AndroidUpdate | null | undefined {
  if (!installed || !record(release) || release.draft !== false || release.prerelease !== false ||
      typeof release.tag_name !== 'string' || !release.tag_name.startsWith('v') || !Array.isArray(release.assets)) return undefined;
  const tag = release.tag_name;
  const version = tag.slice(1);
  const from = parts(installed), to = parts(version);
  if (!from || !to) return undefined;
  if ((to.map((n, i) => n - from[i]).find(n => n !== 0) ?? 0) <= 0) return null;
  const name = `EasyMint-${tag}.apk`;
  const url = `${repo}/releases/download/${tag}/${name}`;
  return release.assets.some(a => record(a) && a.name === name && a.browser_download_url === url &&
    a.state === 'uploaded' && typeof a.size === 'number' && Number.isSafeInteger(a.size) && a.size > 0)
    ? { version, url } : undefined;
}

export function newerAndroidApk(installed: string | null, release: unknown) {
  return releaseResult(installed, release) ?? null;
}

export async function fetchAndroidUpdate(installed: string | null, request: typeof fetch, signal: AbortSignal) {
  if (!canCheckAndroidStableUpdate(installed)) return undefined;
  try {
    const response = await request(latestReleaseApi, { headers: { Accept: 'application/vnd.github+json' }, signal });
    if (!response.ok || (response.url && response.url !== latestReleaseApi)) return undefined;
    return releaseResult(installed, await response.json());
  } catch { return undefined; }
}
