import * as SecureStore from 'expo-secure-store';

/**
 * 已配对的 MiBo 主机。
 *
 * 只存配对凭证（与 `credential-store.ts` 的电脑凭证同类）——MiBo 的聊天历史是业务数据，
 * 按项目的数据边界不落盘：每次连接靠 `view` 现拉，事件通道补增量。
 *
 * `deviceCredential` 不存：那是给「EM 作为 MiBo 的工作设备」用的通道（`/device`），
 * 手机只做聊天端，用 `credential` 打 `/chat` 与 `/events`。
 */
export type MiBoCredential = {
  version: 1;
  /** 主机地址，形如 `https://192.168.1.5:47779`（桌面端 `parseMiBoAddress` 只放行 https 或回环 http） */
  url: string;
  instanceId: string;
  deviceId: string;
  credential: string;
  /** 主机证书 DER 的 SHA-256，小写十六进制、去冒号（桌面端 `miBoFingerprint` 口径） */
  fingerprint: string;
  pairedAt: number;
};

export type MiBoBook = { links: MiBoCredential[]; activeInstanceId: string | null };

const KEY = 'easymint.mibo-links.v1';
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

function isCredential(value: unknown): value is MiBoCredential {
  if (!value || typeof value !== 'object') return false;
  const item = value as Partial<MiBoCredential>;
  return item.version === 1
    && typeof item.url === 'string' && !!item.url
    && typeof item.instanceId === 'string' && !!item.instanceId
    && typeof item.credential === 'string' && !!item.credential
    && typeof item.fingerprint === 'string' && !!item.fingerprint;
}

/** 去重 + 丢坏记录：凭证本写坏时宁可少一台，也不要每次启动都抛 */
function sanitize(value: unknown): MiBoBook {
  if (!value || typeof value !== 'object') return { links: [], activeInstanceId: null };
  const raw = value as { links?: unknown; activeInstanceId?: unknown };
  const links = Array.isArray(raw.links) ? raw.links.filter(isCredential) : [];
  const activeInstanceId = typeof raw.activeInstanceId === 'string'
    && links.some((item) => item.instanceId === raw.activeInstanceId)
    ? raw.activeInstanceId
    : links[0]?.instanceId ?? null;
  return { links, activeInstanceId };
}

async function persist(book: MiBoBook): Promise<void> {
  await SecureStore.setItemAsync(KEY, JSON.stringify({ version: 1, ...book }), OPTIONS);
}

export async function loadMiBoLinks(): Promise<MiBoBook> {
  const raw = await SecureStore.getItemAsync(KEY);
  if (!raw) return { links: [], activeInstanceId: null };
  try {
    return sanitize(JSON.parse(raw));
  } catch {
    return { links: [], activeInstanceId: null };
  }
}

/** 保存（新增或覆盖同一实例）并设为当前主机；返回整本，调用方直接拿去 setState */
export async function saveMiBoLink(credential: MiBoCredential, options: { activate?: boolean } = {}): Promise<MiBoBook> {
  const current = await loadMiBoLinks();
  const existing = current.links.find((item) => item.instanceId === credential.instanceId);
  const next = existing ? { ...existing, ...credential } : credential;
  const links = existing
    ? current.links.map((item) => (item.instanceId === credential.instanceId ? next : item))
    : [...current.links, next];
  const book: MiBoBook = {
    links,
    activeInstanceId: options.activate === false ? current.activeInstanceId ?? credential.instanceId : credential.instanceId,
  };
  await persist(book);
  if(existing && existing.deviceId!==credential.deviceId){
    const {forgetRemote}=await import('./remote-route');
    await forgetRemote(existing).catch(()=>{});
  }
  return book;
}

export async function setActiveMiBoLink(instanceId: string): Promise<MiBoBook> {
  const current = await loadMiBoLinks();
  if (!current.links.some((item) => item.instanceId === instanceId)) return current;
  const book = { ...current, activeInstanceId: instanceId };
  await persist(book);
  return book;
}

/** 移除一台主机；移除的是当前主机时指针落到剩下第一台 */
export async function removeMiBoLink(instanceId: string): Promise<MiBoBook> {
  const current = await loadMiBoLinks();
  const links = current.links.filter((item) => item.instanceId !== instanceId);
  const book: MiBoBook = {
    links,
    activeInstanceId: current.activeInstanceId === instanceId ? links[0]?.instanceId ?? null : current.activeInstanceId,
  };
  await persist(book);
  return book;
}
