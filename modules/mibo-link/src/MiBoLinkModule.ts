import { type NativeModule, requireNativeModule } from 'expo-modules-core';

/** HTTP 响应：状态码与正文都交给上层——MiBo 的错误既走 4xx/5xx，也走 200 + `{ error }`。 */
export type MiBoHttpResponse = { status: number; body: string };

/** 原生模块 `Events(...)` 里声明的三个事件。 */
export type MiBoLinkEvents = {
  onMessage: (payload: { data: string }) => void;
  onClose: (payload: { code: number; reason: string }) => void;
  onFailure: (payload: { message: string; status: number }) => void;
};

declare class MiBoLinkModule extends NativeModule<MiBoLinkEvents> {
  /** 单次请求；`fingerprint` 是配对时记下的证书指纹（DER 的 SHA-256，小写十六进制、去冒号）。 */
  request(
    url: string,
    method: string,
    headers: Record<string, string>,
    body: string | null,
    fingerprint: string,
    /** 整体超时（毫秒）；不传按 12 秒，与桌面端 `rpcRequest` 一致 */
    timeoutMs?: number,
  ): Promise<MiBoHttpResponse>;
  previewDownloadedFile(uri:string,name:string):Promise<boolean>;
  saveDownloadedFile(uri:string,name:string):Promise<boolean>;
  download(url:string,headers:Record<string,string>,fingerprint:string,name:string,size:number,sha256:string):Promise<string>;
  /** 建立事件通道（WebSocket）；帧走 `onMessage`，断开走 `onClose` / `onFailure`。 */
  connect(url: string, headers: Record<string, string>, fingerprint: string): Promise<void>;
  subscribePetThrows?(generation: string | null, subscriptionId: string | null): Promise<boolean>;
  subscribePetStage?(generation:string, subscriptionId:string): Promise<boolean>;
  confirmPetStart?(id:string, subscriptionId:string, started:boolean): Promise<boolean>;
  close(): void;
  remoteEndpoint?(url:string,fingerprint:string,credential:string,profile:string,preferRemote:boolean):Promise<{url:string;fingerprint:string}>;
  updateRemote?(device:string,profile:string):Promise<void>;
  remotePath?(device:string):Promise<string>;
  releaseRemote?(device:string,forget:boolean):Promise<void>;
  enableBackgroundNotifications(url: string, instanceId: string, credential: string, fingerprint: string, profile:string|null,device:string): Promise<void>;
  restoreBackgroundNotifications(url: string, instanceId: string, credential: string, fingerprint: string, profile:string|null,device:string): Promise<void>;
  disableBackgroundNotifications(instanceId: string | null): Promise<void>;
  notificationsAllowed(): Promise<boolean>;
  openNotificationSettings(): Promise<void>;
  backgroundNotificationsState(): Promise<{ instanceId: string | null; state: string }>;
}

export default requireNativeModule<MiBoLinkModule>('MiBoLink');
