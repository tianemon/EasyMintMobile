import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import {randomUUID} from 'node:crypto';

const tick=()=>new Promise(r=>setImmediate(r));
function fixture(){
  const storage=new Map(), writes=[], calls=[], listeners={}, channels=[];
  const host={instanceId:randomUUID(), deviceId:randomUUID(),url:'https://192.168.1.2:47779',credential:'fixture',fingerprint:'9'.repeat(64)};
  const profile={version:1,revision:randomUUID(),instanceId:host.instanceId,deviceId:host.deviceId,
    fingerprint:'7'.repeat(64),port:37331,network:'3'.repeat(64),secret:'4'.repeat(64),peers:['tcp://relay.example.com:11010']};
  const status={instanceId:host.instanceId,state:'connected',remoteAccess:{version:1,enabled:true,revision:profile.revision}};
  const endpoint={url:'https://127.0.0.1:39999',fingerprint:profile.fingerprint};
  const key='mibo.route.'+host.instanceId+'.'+host.deviceId;
  const deps={
    'expo-secure-store':{
      getItemAsync:async k=>storage.get(k),
      setItemAsync:async(k,v)=>{storage.set(k,v);writes.push('save');},
      deleteItemAsync:async k=>storage.delete(k),
    },
    './delivery-card':{singleFlight:()=>()=>{}},
    './interaction':{maintenancePatch:()=>{}}
  };
  const native={
    request:async (url,method,headers,body,pin)=>{
      calls.push({url,method,headers,body,pin});
      let result;
      if(url.endsWith('/status'))result=status;
      if(url.endsWith('/remote-access/profile')){
        if(JSON.parse(body).ack){writes.push('ack');result=true;}
        else result=profile;
      }
      if(url.endsWith('/chat'))result='accepted';
      return {status:200,body:JSON.stringify({result})};
    },
    addListener:(event,fn)=>{listeners[event]=fn;return {remove(){delete listeners[event]}}},
    close:()=>{},connect:async (url,_headers,pin)=>channels.push({url,pin}),
    remoteEndpoint:async()=>endpoint,releaseRemote:async()=>{},updateRemote:async()=>{},
  };
  deps['../../modules/mibo-link']={__esModule:true,default:native};
  function load(file){
    const src=readFileSync(new URL('../src/mibo/'+file+'.ts',import.meta.url),'utf8');
    const js=ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
    const exports={};vm.runInNewContext(js,{exports,require:n=>deps[n]??{},setTimeout,clearTimeout});return exports;
  }
  deps['./url']=load('url');
  const {RemoteRoute,forgetRemote}=load('remote-route');
  const {MiBoLink}=load('link');
  const open=()=>new MiBoLink(host,new RemoteRoute(host));
  return {key,storage,profile,host,status,native,calls,channels,writes,open,endpoint,RemoteRoute,forgetRemote,listeners};
}

test('existing pairing saves the remote profile before acknowledging and never overwrites LAN',async()=>{
  const f=fixture();
  await f.open().status();await tick();
  assert.deepEqual(f.writes,['save','ack']);
  assert.deepEqual(JSON.parse(f.storage.get(f.key)),f.profile);
  assert.equal(f.calls[1].pin,f.host.fingerprint);
  assert.ok(f.calls.every(c=>c.headers.authorization==='Bearer fixture'));
  assert.equal(f.host.url,'https://192.168.1.2:47779');
  await f.forgetRemote(f.host);
  assert.equal(f.storage.size,0);
});

test('status, WS and sends share a verified endpoint, preserving the event cursor and sending only once',async()=>{
  const f=fixture();f.status.remoteAccess.acknowledged=true;
  f.storage.set(f.key,JSON.stringify(f.profile));
  let races=0;
  f.native.remoteEndpoint=async()=>{races++;return f.endpoint};
  const link=f.open(),stop=link.subscribeEvents({onEvent:()=>{},onState:()=>{},onFailure:assert.fail});
  try{
    const [status,answer]=await Promise.all([link.status(),link.rpc('send',[{text:'帮我记一笔',requestId:'ticket'}])]);
    assert.equal(races,1);assert.equal(answer,'accepted');assert.equal(status.remoteRoute,true);
    assert.equal(f.channels[0].url,'wss://127.0.0.1:39999/events?after=0');
    assert.equal(f.channels[0].pin,f.endpoint.fingerprint);
    f.listeners.onMessage({data:JSON.stringify({id:45,channel:'mintbot:changed'})});
    f.native.remoteEndpoint=async()=>f.host;
    link.retryNow();await tick();
    assert.equal(f.channels.at(-1).url,'wss://192.168.1.2:47779/events?after=45');
    assert.equal(f.calls.filter(c=>c.url.endsWith('/chat')).length,1);
    assert.equal(f.calls.find(c=>c.url.endsWith('/chat')).pin,f.endpoint.fingerprint);
  }finally{stop()}
});

test('a foreign device profile is ignored, and a late network probe cannot open an old pairing',async()=>{
  const f=fixture();
  f.storage.set(f.key,JSON.stringify({...f.profile,deviceId:randomUUID()}));
  assert.equal(await new f.RemoteRoute(f.host).resolve(),f.host);
  f.storage.set(f.key,JSON.stringify(f.profile));
  let finish;
  f.native.remoteEndpoint=()=>new Promise(r=>finish=r);
  const stop=f.open().subscribeEvents({onEvent:()=>{},onState:assert.fail,onFailure:assert.fail});
  await tick();stop();finish(f.endpoint);await tick();
  assert.equal(f.channels.length,0);
});

test('turning off an enrolled route stops remote traffic and leaves the local pairing usable',async()=>{
  const f=fixture();let releases=0;
  f.storage.set(f.key,JSON.stringify(f.profile));
  f.native.remoteEndpoint=async()=>f.host;
  f.native.releaseRemote=async()=>{releases++};
  const route=new f.RemoteRoute(f.host);
  const local=await route.resolve();
  route.learn({...f.status,remoteAccess:{version:1,enabled:false}},local);
  route.invalidate(true);
  f.native.remoteEndpoint=async()=>f.endpoint;
  assert.equal(await route.resolve(),f.host);
  assert.equal(releases,1);
  assert.equal(f.storage.size,1);
  route.resume();route.invalidate();
  assert.equal(await route.resolve(),f.endpoint);
});

test('network label and Lucide question mark share one accessible trigger, with help only while open',()=>{
  const source=readFileSync(new URL('../src/screens/MiBoNetworkRow.tsx',import.meta.url),'utf8');
  const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022}}).outputText;
  const jsx=(type,props)=>({type,props});
  const walk=x=>Array.isArray(x)?x.flatMap(walk):x?.props?[x,...walk(x.props.children)]:[];
  const slots=[];let index=0;
  const deps={
    react:{useRef:()=>({current:{measureInWindow:f=>f(18,180,97,44)}}),useEffect:()=>{},
      useState:v=>{const i=index++;if(!(i in slots))slots[i]=v;return [slots[i],next=>slots[i]=next];}},
    'react-native':{View:'view',Pressable:'button',ScrollView:'scroll',Modal:'modal',StyleSheet:{},useWindowDimensions:()=>({width:320,height:680})},
    'react-native-svg':{Line:'dash'},'lucide-react-native':{CircleHelp:'help'},
    'react/jsx-runtime':{jsx,jsxs:jsx},'react-native-safe-area-context':{useSafeAreaInsets:()=>({top:30,bottom:12,left:0,right:0})},
    '../components/Typography':{Text:'text'},'../theme/theme-context':{useTheme:()=>({colors:{}}),useThemedStyles:()=>({})},
    '../theme/tokens':{space:{s1:4,s4:16}},
  };
  const exports={};vm.runInNewContext(code,{exports,require:key=>deps[key]??{}});
  const render=()=>{index=0;return walk(exports.MiBoNetworkRow({device:'phone',remote:false,offline:false}));};
  const first=render();
  assert(!first.some(x=>x.type==='modal'));
  const trigger=first.find(x=>x.props.accessibilityLabel==='联网方式');
  assert(walk(trigger).some(x=>x.type==='help'));
  assert(walk(trigger).some(x=>x.type==='dash' && x.props.strokeDasharray));
  trigger.props.onPress();
  const opened=render();
  const words=opened.filter(n=>n.type==='text').map(n=>n.props.children).join('');
  for(const label of ['EasyTier','正常联网','局域网接入','远程访问'])assert(words.includes(label));
  opened.find(n=>n.type==='modal').props.onRequestClose();
  assert(!render().some(x=>x.type==='modal'));
});
