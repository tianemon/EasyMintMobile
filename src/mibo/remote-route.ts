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
  private learned?: Promise<void>;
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
  invalidate(failed=false){
    if(failed && this.current)this.preferRemote=this.current.url===this.c.url;
    else if(!failed)this.preferRemote=false;
    ++this.epoch;this.current=undefined;this.pending=undefined;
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
    if(!offer || offer.version!==1)return;
    if(!offer.enabled){
      if(!this.paused){
        this.paused=true;
        void MiBoLinkNative.releaseRemote?.(this.c.deviceId,true).catch(()=>{});
      }
      return;
    }
    this.paused=false;
    if(!offer.revision || this.learned)return;
    const job=this.sync(offer.revision,!!offer.acknowledged,via);
    this.learned=job;
    // A failed profile update must never take down the paired LAN session.
    void job.catch(()=>{}).finally(()=>{this.learned=undefined;});
  }
  private async sync(revision:string,acknowledged:boolean,via:Endpoint){
    const {instanceId,deviceId,credential}=this.c;
    const post=async(ack?:string)=>{
      const r=await MiBoLinkNative.request(via.url+'/remote-access/profile','POST',
        {authorization:'Bearer '+credential,'content-type':'application/json'},
        JSON.stringify({instanceId,deviceId,ack}),via.fingerprint);
      if(r.status!==200)throw Error('远程配置同步失败');
      return JSON.parse(r.body).result;
    };
    const cached=await this.profile;
    if(this.closed||this.paused)return;
    if(!cached || JSON.parse(cached).revision!==revision) {
      const next=await post();
      if(this.closed||this.paused||!valid(this.c,next)||next.revision!==revision)return;
      const value=JSON.stringify(next);
      await SecureStore.setItemAsync(key(this.c),value,options);
      this.profile=Promise.resolve(value);
      if(this.closed||this.paused)return;
    }else if(acknowledged)return;
    if(!this.closed&&!this.paused){
      const profile=await this.profile;
      if(await post(revision) && profile && !this.closed && !this.paused)
        await MiBoLinkNative.updateRemote?.(deviceId,profile);
    }
  }
  get remote(){return !!this.current && this.current.url!==this.c.url;}
}
