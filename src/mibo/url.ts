/** 主机返回的错误：4xx/5xx 与 `200 + { error }` 两种都要当失败（桌面端 `rpcRequest` 同口径）。 */
export class MiBoError extends Error {
  readonly status?: number;

  constructor(message: string, status?: number) {
    super(message);
    this.name = 'MiBoError';
    this.status = status;
  }
}

/**
 * 只取 origin：桌面端 `parseMiBoAddress` 要求地址不带路径、查询串与凭据，
 * 配对信息里的 `url` 是主机自己给的，但扫码/粘贴来的字符串未必干净。
 *
 * 单独成一个模块：这里不引原生模块，node:test 能直接验（`npm test` 跑的是 `.ts` 源码）。
 */
export function normalizeMiBoUrl(raw: string): string {
  const url = new URL(raw.trim());
  const loopback = /^(127\.0\.0\.1|\[::1\]|localhost)$/.test(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) {
    throw new MiBoError('MiBo 需要 HTTPS 地址。本机连接可使用回环地址。');
  }
  if (url.username || url.password || (url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) {
    throw new MiBoError('MiBo 地址只能包含协议、主机与端口。');
  }
  return url.origin;
}
