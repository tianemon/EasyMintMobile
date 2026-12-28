import * as SecureStore from 'expo-secure-store';
import MiBoLinkNative from '../../modules/mibo-link';
import type {MiBoCredential} from './credential-store';
import type {MiBoStatus} from './types';

type Profile = {
  version:1; instanceId:string; deviceId:string; revision:string;
  network:string; secret:string; port:number; peers:string[]; fingerprint:string;
};
export type Endpoint = {url:string;fingerprint:string};
const options={ keychainAccessible:SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const key = (c:MiBoCredential) => 'mibo.route.'+c.instanceId+'.'+c.deviceId;
function valid(c:MiBoCredential,p?:Profile):p is Profile {
  return !!p && p.version===1 && p.instanceId===c.instanceId && p.deviceId===c.deviceId &&
    typeof p.revision==='string' && [p.network,p.secret,p.fingerprint].every(s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s)) &&
    Number.isInteger(p.port) && p.port>=1024 && p.port<=65535 &&
    Array.isArray(p.peers) && p.peers.length>0 && p.peers.every(s=>typeof s==='string'&&/^tcp:\/\/[a-z0-9.-]+:11010$/.test(s));
}
export async function savedRemote(c:MiBoCredential):Promise<string|null> {
  if (!MiBoLinkNative.remoteEndpoint) return null;
  try {
    const saved=await SecureStore.getItemAsync(key(c),options);
    return saved&&valid(c,JSON.parse(saved)) ? saved : null;
  } catch { return null; }
}
export async function forgetRemote(c:MiBoCredential) {
  try { await SecureStore.deleteItemAsync(key(c),options); }
  finally { await MiBoLinkNative.releaseRemote?.(c.deviceId,true); }
}

// Keep the paired origin immutable. Only authenticated read probes race. The selected
// endpoint is shared by the event stream, downloads and all commands for this pairing.
export class RemoteRoute {
  private current?: Endpoint;
  private pending?: Promise<Endpoint>;
  private learning?:string;
  private retry?:ReturnType<typeof setTimeout>;
  private delay=1500;
  private syncEpoch=0;
  private profile:Promise<string|null>;
  private epoch=0;
  private closed=false;
  private preferRemote=false;
  private paused=false;
  constructor(private c:MiBoCredential) { this.profile=savedRemote(c); }
  resolve():Promise<Endpoint> {
    if(this.closed)return Promise.reject(Error('MiBo 配对已切换。'));
    if(this.current)return Promise.resolve(this.current);
    if(this.pending)return this.pending;
    const epoch=this.epoch;
    const job=this.profile.then(async profile=>{
      if(this.closed||epoch!==this.epoch)throw Error('连接已切换。');
      const selected=!this.paused&&profile&&MiBoLinkNative.remoteEndpoint
        ? await MiBoLinkNative.remoteEndpoint(this.c.url,this.c.fingerprint,this.c.credential,profile,this.preferRemote)
        : this.c;
      if(this.closed||epoch!==this.epoch)throw Error('连接已切换。');
      this.current=selected;
      return selected;
    });
    this.pending=job;
    const clear=()=>{ if(this.pending===job)this.pending=undefined; };
    void job.then(clear,clear);
    return job;
  }
  private cancelSync(){
    ++this.syncEpoch;
    clearTimeout(this.retry);
    this.retry=undefined;
    this.learning=undefined;
    this.delay=1500;
  }
  get cached(){return this.current;}
  // Probe before replacing a remote event stream. A slow HTTP request and
  // a failed WebSocket are independent, even over the same tunnel.
  async probeRemote(via:Endpoint):Promise<Endpoint|undefined>{
    if(!this.remote || this.current!==via || !MiBoLinkNative.remoteEndpoint)return;
    const profile=await this.profile;
    if(!profile || this.current!==via || this.closed || this.paused)return;
    const selected=await MiBoLinkNative.remoteEndpoint(this.c.url,this.c.fingerprint,this.c.credential,profile,true);
    return this.current===via ? selected : undefined;
  }
  invalidate(failed=false,verified?:Endpoint){
    this.cancelSync();
    if(failed && this.current)this.preferRemote=this.current.url===this.c.url;
    else if(!failed)this.preferRemote=false;
    ++this.epoch;this.current=verified;this.pending=undefined;
  }
  resume(){
    // An explicit foreground attempt can rediscover a host re-enabled while we were away.
    this.paused=false;
  }
  close(){
    this.closed=true;this.invalidate();
    void MiBoLinkNative.releaseRemote?.(this.c.deviceId,false).catch(()=>{});
  }
  learn(status:MiBoStatus,via:Endpoint){
    if(this.closed || !MiBoLinkNative.remoteEndpoint || status.instanceId!==this.c.instanceId || via!==this.current)return;
    const offer=status.remoteAccess;
    if(!offer || offer.version!==1){this.cancelSync();return;}
    if(!offer.enabled){
      this.cancelSync();
      if(!this.paused){
        this.paused=true;
        void MiBoLinkNative.releaseRemote?.(this.c.deviceId,true).catch(()=>{});
      }
      return;
    }
    this.paused=false;
    const revision=offer.revision;
    if(!revision || this.learning===revision)return;
    this.cancelSync();
    const epoch=this.syncEpoch;
    this.learning=revision;
    const active=()=>!this.closed && !this.paused && this.current===via && this.syncEpoch===epoch;
    // Retry only the profile exchange. A successful save followed by a lost
    // acknowledgement only needs a new acknowledgement, never a new pairing.
    const attempt=()=>{
      if(!active())return;
      void this.sync(revision,!!offer.acknowledged,via,active).then(()=>{
        if(active())this.cancelSync();
      },()=>{
        if(!active())return;
        this.retry=setTimeout(attempt,this.delay);
        this.delay=Math.min(this.delay*2,30_000);
      });
    };
    attempt();
  }
  private async sync(revision:string,acknowledged:boolean,via:Endpoint,active:()=>boolean){
    const {instanceId,deviceId,credential}=this.c;
    const post=async(ack?:string)=>{
      const r=await MiBoLinkNative.request(via.url+'/remote-access/profile','POST',
        {authorization:'Bearer '+credential,'content-type':'application/json'},
        JSON.stringify({instanceId,deviceId,ack}),via.fingerprint);
      if(r.status===401 || r.status===403 || r.status===404){
        if(active())this.cancelSync();
        return;
      }
      if(r.status!==200)throw Error('远程配置同步失败');
      return JSON.parse(r.body).result;
    };
    let value=await this.profile;
    if(!active())return;
    if(!value || JSON.parse(value).revision!==revision) {
      const next=await post();
      if(!active())return;
      if(!valid(this.c,next)||next.revision!==revision)throw Error('远程配置不匹配');
      value=JSON.stringify(next);
      await SecureStore.setItemAsync(key(this.c),value,options);
      if(!active())return;
      this.profile=Promise.resolve(value);
    }else if(acknowledged)return;
    await MiBoLinkNative.updateRemote?.(deviceId,value);
    if(!active())return;
    const confirmed=await post(revision);
    if(active() && confirmed!==true)throw Error('远程配置未确认');
  }
  get remote(){return !!this.current && this.current.url!==this.c.url;}
}
