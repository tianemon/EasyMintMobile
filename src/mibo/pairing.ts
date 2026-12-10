import type { RemoteClient } from '../connection/remote-client';
import type { MiBoPairingPayload } from '../protocol/types';
import { saveMiBoLink } from './credential-store';
import type { MiBoCredential } from './credential-store';
import { pairWithMiBo } from './link';

/**
 * 桌面端确认框的寿命是 90 秒（`mibo-desktop.ts` 的 `MOBILE_PAIR_TTL_MS`），
 * 命令超时给到 100 秒：让桌面端先结算，手机拿到的是它的具体错误而不是自己的通用超时。
 */
const PAIRING_COMMAND_TIMEOUT_MS = 100_000;

/**
 * 走电脑的加密通道申请接入 MiBo，拿到配对信息后**直连**主机。
 *
 * 复用调用方已经连上的那条连接：桌面端对同一台设备只保留一条（`handleHello` 会把旧连接顶掉），
 * 自己另开一条会把 App 的主连接踢断。
 */
export async function pairMiBoFromPc(input: {
  client: RemoteClient;
  /** 上报给 MiBo 的设备名（`/pair` 的 `label`，1–128 字符） */
  deviceName: string;
}): Promise<MiBoCredential> {
  const payload = await input.client.command<MiBoPairingPayload>('mibo.pairing', {
    data: { deviceName: input.deviceName },
    timeoutMs: PAIRING_COMMAND_TIMEOUT_MS,
  });
  // 指纹是直连的安全锚：没有它就只能盲信，主机是回环 http 时不会有。
  if (!payload.fingerprint) throw new Error('MiBo 主机没有证书指纹，无法安全连接。');
  const credential = await pairWithMiBo({
    url: payload.url,
    invite: payload.invite,
    instanceId: payload.instanceId,
    fingerprint: payload.fingerprint,
    label: input.deviceName,
  });
  await saveMiBoLink(credential, { activate: false });
  return credential;
}
