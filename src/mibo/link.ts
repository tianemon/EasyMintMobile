import type {Endpoint,RemoteRoute} from "./remote-route";
import * as FileSystem from 'expo-file-system/legacy';
import { PET_THROW, throwReceiver, validGeneration } from './pet-throw';
import { maintenancePatch } from './interaction';
import { singleFlight } from './delivery-card';
import MiBoLinkNative from '../../modules/mibo-link';
import type { MiBoCredential } from './credential-store';
import type { MiBoEvent, MiBoStatus, MiBoHostRecovery, MintBotView } from './types';
import { MiBoError, normalizeMiBoUrl } from './url';

export { MiBoError, normalizeMiBoUrl };

// A transport failure is distinct from a rejection returned by the host.
class InterruptedResponse extends Error {}

function parseResult(status: number, body: string): unknown {
  let parsed: unknown;
  try {
    parsed = JSON.parse(body || '{}');
  } catch {
    throw new MiBoError(status >= 400 ? `MiBo 连接请求失败（${status}）。` : 'MiBo 返回了无法解析的响应。', status);
  }
  const row = parsed as { result?: unknown; error?: unknown };
  if (status >= 400 || typeof row.error === 'string') {
    throw new MiBoError(typeof row.error === 'string' ? row.error : `MiBo 连接请求失败（${status}）。`, status);
  }
  return row.result;
}

/**
 * 用一次性邀请换本机凭证。无需已有凭证——这是整条链路的入口。
 *
 * `instanceId` 传了就必须与回执一致（桌面端 `connectMiBoInvitation` 同款）：邀请被别的实例消费时能立刻发现。
 */
export async function pairWithMiBo(input: {
  url: string; invite: string; label: string; fingerprint: string; instanceId?: string;
}): Promise<MiBoCredential> {
  const url = normalizeMiBoUrl(input.url);
  const response = await MiBoLinkNative.request(url + '/pair', 'POST', { 'content-type': 'application/json' },
    JSON.stringify({ invite: input.invite, label: input.label }), input.fingerprint);
  const result = parseResult(response.status, response.body) as {
    instanceId?: unknown; deviceId?: unknown; credential?: unknown; deviceCredential?: unknown;
  };
  if (typeof result.instanceId !== 'string' || typeof result.deviceId !== 'string' || typeof result.credential !== 'string') {
    throw new MiBoError('MiBo 配对回执不完整。');
  }
  if (input.instanceId && result.instanceId !== input.instanceId) {
    throw new MiBoError('配对回执与预期的 MiBo 实例不符。');
  }
  return {
    version: 1, url, instanceId: result.instanceId, deviceId: result.deviceId,
    credential: result.credential, fingerprint: input.fingerprint, pairedAt: Date.now(),
  };
}

export type MiBoEventHandlers = {
  onEvent: (event: MiBoEvent) => void;
  /** `open` 变化用于界面上的连接态；重连由这里自己排程，调用方不用管。 */
  onState: (open: boolean) => void;
  onFailure: (message: string) => void;
};

/** 重连退避：主机不在当前网络（换了 Wi-Fi、蜂窝、离家）时，别每 2.5 秒去撞一次 12 秒超时。 */
const RECONNECT_DELAYS_MS = [0, 1_000, 2_500, 5_000, 10_000];

/**
 * 一台已配对 MiBo 主机的协议客户端。
 *
 * 事件通道的游标（`after`）在这里维护：主机的事件日志只留约 512 条，断档时由调用方重拉 `view`。
 */
export class MiBoLink {
  private after = 0;
  private stage?: {
    generation:string; subscriptionId:string; play:(raw:unknown)=>Promise<boolean>; ticket?:string;
  };
  private onThrow?: (frame: unknown) => void;
  private stopped = true;
  /** 设备完全断网时为 true：只停重连排程，连接本身仍由对端 close / 网络失败来结束。 */
  private suspended = false;
  private attempt = 0;
  private checking = false;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private open: (() => void) | undefined;

  constructor(private readonly link: MiBoCredential, private readonly route?:RemoteRoute) {}
  matchesPairing(pairing: MiBoCredential): boolean { return this.link === pairing; }
  matchesInstance(id:string):boolean { return this.link.instanceId===id; }

  private headers(): Record<string, string> {
    // 不带 `x-easymint-platform`：主机只认 darwin/win32/linux，手机传什么都会落成 null（不影响认证）。
    return { authorization: `Bearer ${this.link.credential}` };
  }

  private readonly downloading = singleFlight<string>();
  private readonly cachedDeliveries = new Map<string,string>();

  async openDelivery(id:string):Promise<{name:string;uri?:string;base64?:string}> {
    let file:{id:string;name:string;size:number;sha256:string};
    try { file=await this.rpc('delivery-info',[id]); }
    catch { return this.rpc('open-delivery',[id],60_000); } // legacy text-file receipts
    // Validate the receipt with this paired host even on a cache hit.
    const key = JSON.stringify([file.id,file.sha256,file.name,file.size]);
    const uri = await this.downloading(key, async () => {
      const cached = this.cachedDeliveries.get(key);
      if (cached && (await FileSystem.getInfoAsync(cached)).exists) return cached;
      const target = this.route ? await this.route.resolve() : this.link;
      const path = await MiBoLinkNative.download(`${target.url}/files/${encodeURIComponent(file.id)}`,this.headers(),target.fingerprint,file.name,file.size,file.sha256);
      this.cachedDeliveries.set(key,path);
      return path;
    });
    return {name:file.name,uri};
  }

  async status(foreground=false): Promise<MiBoStatus> {
    const cached=foreground && this.route?.cached;
    const check=cached && !this.stopped && !this.suspended;
    const target = this.route ? await this.route.resolve() : this.link;
    let response;
    try {
      response=await MiBoLinkNative.request(`${target.url}/status`, 'GET', this.headers(), null, target.fingerprint,check?1800:undefined);
    } catch(error) {
      // A half-open socket may still look connected on resume. Rebuild only
      // on a failed read of the cached path. Do not retry application writes.
      if(!check || this.stopped || this.suspended || this.route?.cached!==cached)throw error;
      const verified=await this.route?.probeRemote(target).catch(()=>undefined);
      if(this.stopped || this.suspended || this.route?.cached!==cached)throw error;
      if(verified?.url!==target.url || verified.fingerprint!==target.fingerprint)this.reconnect(verified);
      return this.status();
    }
    const status=parseResult(response.status, response.body) as MiBoStatus;
    this.route?.learn(status,target);
    return this.route?.remote ? {...status,remoteRoute:true} : status;
  }

  async recoveryStatus():Promise<MiBoHostRecovery> {
    const target=this.route ? await this.route.resolve() : this.link;
    const response=await MiBoLinkNative.request(target.url+'/host-recovery/status','POST',
      {...this.headers(),'content-type':'application/json'},JSON.stringify({instanceId:this.link.instanceId}),target.fingerprint,4_000);
    const result=parseResult(response.status,response.body) as MiBoHostRecovery;
    if(result?.instanceId!==this.link.instanceId||!['starting','ready','stopping','stopped','failed'].includes(result.workerState)||
       typeof result.canRestart!=='boolean')throw new MiBoError('无法确认原主机守护状态。');
    return result;
  }

  async restartService():Promise<MiBoStatus> {
    const target=this.route ? await this.route.resolve() : this.link;
    const response=await MiBoLinkNative.request(target.url+'/host-recovery/restart','POST',
      {...this.headers(),'content-type':'application/json'},JSON.stringify({instanceId:this.link.instanceId}),target.fingerprint,85_000);
    if(parseResult(response.status,response.body)!==true)throw new MiBoError('未确认 MiBo 服务恢复。');
    const status=await this.status();
    if(status.instanceId!==this.link.instanceId||!['connected','needs-model'].includes(status.state))
      throw new MiBoError('未确认原 MiBo 主机服务恢复。');
    return status;
  }

  /** `POST /chat { method, args }`；`args` 最多两项（主机 `miboRequest` 的约束）。 */
  async rpc<T>(method: string, args: unknown[] = [], timeoutMs?: number): Promise<T> {
    // Attach only at send time. No credential/target is saved with the draft or replayed after reconnect.
    const stage = this.stage;
    if (method === 'send' && stage && !this.stopped && !this.suspended) {
      const input = args[0] as { requestId?:string; boundary?:{ generation?:string } } | undefined;
      if (input?.requestId && input.boundary?.generation === stage.generation) {
        stage.ticket = input.requestId;
        args = [{ ...input, petTicket:{ id:input.requestId, persona:'free', protocol:2,
          phone:{ generation:stage.generation, subscriptionId:stage.subscriptionId } } }];
      }
    }
    const maintenance = method === 'background-personalization';
    const enabled = args[0];
    if (maintenance && enabled !== undefined && typeof enabled !== 'boolean') throw new Error('后台个性化开关无效');
    const payload = maintenance ? maintenancePatch(typeof enabled === 'boolean' ? enabled : undefined) : { method, args };
    const target=this.route ? await this.route.resolve() : this.link;
    const body=JSON.stringify(payload);
    const request = () => MiBoLinkNative.request(target.url + (maintenance ? '/config' : '/chat'), 'POST',
      { ...this.headers(), 'content-type': 'application/json' },
      body, target.fingerprint, timeoutMs);
    const response = await request().catch(error=>{
      // Only pure reads can be repeated when an idle pooled connection closes mid-response.
      if (['profile','role-settings','providers','read-memory','persona-settings','host-web-settings','unread','background-personalization'].includes(method)
          && !args.length && !this.stopped && !this.suspended && this.route?.cached===target
          && /unexpected end of stream|connection reset|broken pipe/i.test(String(error))) return request();
      throw error;
    }).catch(error=>{
        // Confirm a transport outage with one shared read. Never replay a write.
        if (!this.checking && !this.stopped && !this.suspended && this.route?.cached===target) {
          this.checking=true;
          void this.status(true).catch(()=>{}).finally(()=>{this.checking=false;});
        }
        if (/unexpected end of stream|connection reset|broken pipe/i.test(String(error)))
          throw new InterruptedResponse(method==='send'?'未确认送达':'连接中断，未收到主机回执');
        throw error;
      });
    if (response.status >= 300 && response.status < 400) throw new MiBoError('MiBo 连接地址发生重定向，请核对主机地址', response.status);
    return parseResult(response.status, response.body) as T;
  }

  // Only the chat outbox has a durable request ID and a conversation boundary.
  // Verify the original host history first. Never replay a generic RPC.
  async deliverChat(args:[Record<string,unknown>], current:()=>boolean) {
    const {requestId,boundary}=args[0];
    const generation=(boundary as {generation?:string}|undefined)?.generation;
    const active=()=>!this.stopped && !this.suspended && current();
    try {
      return await this.rpc('send',args);
    } catch (error) {
      if (!(error instanceof InterruptedResponse) || !active() || !generation ||
          typeof requestId!=='string' || !requestId) throw error;
      const view=await this.rpc<MintBotView>('view',[80,true]).catch(()=>undefined);
      if (!active() || view?.generation!==generation || !Array.isArray(view.messages)) throw error;
      if (view.messages.some(m=>m.role==='user' && m.requestId===requestId)) return 'recorded';
      if (view.supportsContinuousChat!==true || view.inputError) throw error;
      return this.rpc('send',args);
    }
  }

  async enablePet(generation:string, subscriptionId:string, play:(raw:unknown)=>Promise<boolean>) {
    const scope = this.onThrow;
    if (!scope || !MiBoLinkNative.confirmPetStart || !MiBoLinkNative.subscribePetStage) return;
    const enabled = await MiBoLinkNative.subscribePetStage(generation, subscriptionId);
    if (enabled && this.onThrow === scope && !this.stopped && !this.suspended)
      this.stage = { generation, subscriptionId, play };
  }

  private async onPet(frame: { id?:unknown; value?:{id?:unknown;generation?:unknown;subscriptionId?:unknown;performance?:unknown} }) {
    const stage = this.stage, value = frame.value;
    if (!stage || !stage.ticket || 'id' in frame || !value || value.subscriptionId !== stage.subscriptionId ||
      value.generation !== stage.generation || value.id !== stage.ticket) return;
    const id = stage.ticket;
    stage.ticket = undefined;
    const started = await stage.play(value.performance).catch(() => false);
    if (stage === this.stage) await MiBoLinkNative.confirmPetStart?.(id, stage.subscriptionId, started);
  }

  watchThrows(generation: string, subscriptionId: string, receive: (fileId: string) => void) {
    if (this.stopped || this.suspended || !MiBoLinkNative.subscribePetThrows || !validGeneration(generation)) return;
    const accept = throwReceiver(this.link.instanceId, generation, subscriptionId, receive);
    this.stage = undefined;
    this.onThrow = accept;
    void MiBoLinkNative.subscribePetThrows(generation, subscriptionId).catch(() => {});
    return () => {
      if (this.onThrow !== accept) return;
      this.stage = undefined; this.onThrow = undefined;
      void MiBoLinkNative.subscribePetThrows?.(null, null).catch(() => {});
    };
  }

  /**
   * 订阅事件通道并自动重连；返回停止函数。
   *
   * 主机侧有 25 秒 ping/pong 心跳，OkHttp 的 WebSocket 会自动应答，这里不用自己发心跳。
   */
  subscribeEvents(handlers: MiBoEventHandlers): () => void {
    this.stopped = false;
    this.suspended = false;
    this.attempt = 0;
    let sequence=0;
    const schedule = (): void => {
      if (this.stopped || this.suspended) return;
      this.route?.invalidate(true);
      clearTimeout(this.retry);
      const delay = RECONNECT_DELAYS_MS[Math.min(this.attempt, RECONNECT_DELAYS_MS.length - 1)];
      this.attempt += 1;
      this.retry = setTimeout(() => this.open?.(), delay);
    };
    this.open = () => {
      if (this.stopped || this.suspended) return;
      this.stage = undefined; this.onThrow = undefined;
      const attempt=++sequence;
      const stale=()=>this.stopped || this.suspended || attempt!==sequence;
      const connect=async()=>{
        const target=this.route ? await this.route.resolve() : this.link;
        if(stale())return;
        const url = `${target.url.replace(/^http/, 'ws')}/events?after=${this.after}`;
        await MiBoLinkNative.connect(url,this.headers(),target.fingerprint);
      };
      void connect().then(() => {
        if (stale()) return;
        this.attempt = 0;
        handlers.onState(true);
      }).catch((error: unknown) => {
        if (stale()) return;
        handlers.onState(false);
        handlers.onFailure(error instanceof Error ? error.message : String(error));
        schedule();
      });
    };
    const subscriptions = [
      MiBoLinkNative.addListener('onMessage', (payload: { data?: unknown }) => {
        try {
          const frame = JSON.parse(String(payload.data ?? ''));
          // Ephemeral hints never consume an event cursor, even if a malformed frame carries one.
          if (frame?.channel === 'mintbot:pet-perform') { void this.onPet(frame).catch(() => {}); return; }
          if (frame?.channel === PET_THROW) { this.onThrow?.(frame); return; }
          const event = frame as MiBoEvent;
          // 游标只前进：重连补发会带上旧帧，重复应用会让界面闪回。
          if (typeof event.id !== 'number' || event.id <= this.after) return;
          this.after = event.id;
          handlers.onEvent(event);
        } catch { /* 畸形帧丢弃：主机的事件结构由它自己保证，这里不该因此断开整条通道 */ }
      }),
      MiBoLinkNative.addListener('onClose', () => {
        if (this.stopped) return;
        this.stage = undefined;
        handlers.onState(false);
        schedule();
      }),
      MiBoLinkNative.addListener('onFailure', (payload: { message?: unknown }) => {
        if (this.stopped) return;
        this.stage = undefined;
        handlers.onState(false);
        handlers.onFailure(String(payload.message ?? 'MiBo 事件通道断开。'));
        schedule();
      }),
    ];
    this.open();
    return () => {
      this.stopped = true;
      this.route?.close();
      this.stage = undefined; this.onThrow = undefined;
      this.open = undefined;
      clearTimeout(this.retry);
      subscriptions.forEach((subscription) => subscription.remove());
      MiBoLinkNative.close();
    };
  }

  /**
   * 立刻重建事件通道（网络变了、用户点重试）。
   *
   * 无条件重来：网络切换后旧 socket 可能还没被判死，但已经收不到东西了。
   */
  resumeRemote(): void { this.route?.resume(); }
  retryNow(): void { this.reconnect(); }
  private reconnect(verified?:Endpoint): void {
    if (this.stopped) return;
    this.suspended = false;
    this.route?.resume();
    this.route?.invalidate(false,verified);
    this.attempt = 0;
    clearTimeout(this.retry);
    this.open?.();
  }

  /** 设备完全断网时暂停重连排程：空转只会反复等到超时。 */
  suspend(): void {
    this.suspended = true;
    this.route?.invalidate();
    this.stage = undefined; this.onThrow = undefined;
    clearTimeout(this.retry);
  }
}
