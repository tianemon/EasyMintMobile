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
  const render=(remote=false,offline=false)=>{index=0;return walk(exports.MiBoNetworkRow({device:'phone',remote,offline}));};
  assert(render(true).some(n=>n.props.children==='远程连接'));
  assert(render(true,true).some(n=>n.props.children==='未连接'));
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

test('foreground checks keep healthy sockets, replace stale LAN and preserve the event cursor',async()=>{
  const f=fixture();
  f.storage.set(f.key,JSON.stringify(f.profile));
  f.status.remoteAccess.acknowledged=true;
  let attempts=0;
  f.native.remoteEndpoint=async()=>++attempts===1?f.host:f.endpoint;
  const link=f.open(),stop=link.subscribeEvents({onEvent:()=>{},onState:()=>{},onFailure:assert.fail});
  try{
    await link.status();await tick();
    f.listeners.onMessage({data:JSON.stringify({id:31,channel:'mintbot:changed'})});
    await link.status(true);
    assert.equal(attempts,1);assert.equal(f.channels.length,1);
    const get=f.native.request;
    f.native.request=async(...args)=>{
      if(args[0].startsWith(f.host.url)){assert.equal(args[5],1800);throw Error('old Wi-Fi');}
      return get(...args);
    };
    link.resumeRemote();
    assert.equal((await link.status(true)).remoteRoute,true);
    await tick();
    assert.equal(attempts,2);
    assert.equal(f.channels.at(-1).url,'wss://127.0.0.1:39999/events?after=31');
    f.native.request=async()=>({status:401,body:'{"error":"revoked"}'});
    await assert.rejects(link.status(true));
    assert.equal(attempts,2);
  }finally{stop();}
});

test('profile and ACK recover independently without repeating a business request',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(),request=f.native.request;
  let reads=0,acks=0;
  f.native.request=async(...args)=>{
    if(args[0].endsWith('/profile')){
      if(JSON.parse(args[3]).ack){if(++acks===1)throw Error('ack lost');}
      else if(++reads===1)throw Error('offline');
    }
    return request(...args);
  };
  const link=f.open();
  await link.status();await tick();
  await link.rpc('send',[{text:'记一笔',requestId:'test'}]);
  await link.status();await tick();
  assert.equal(reads,1);
  t.mock.timers.tick(1500);await tick();
  assert.deepEqual(f.writes,['save']);
  t.mock.timers.tick(3000);await tick();
  t.mock.timers.tick(60000);await tick();
  assert.deepEqual(f.writes,['save','ack']);
  assert.equal(reads,2);assert.equal(acks,2);
  assert.equal(f.calls.filter(c=>c.url.endsWith('/chat')).length,1);
});

test('disable and pairing changes cancel pending profile retries',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  for(const disable of [true,false]){
    const f=fixture(),route=new f.RemoteRoute(f.host),via=await route.resolve();
    let calls=0;
    f.native.request=async()=>{calls++;throw Error('offline')};
    route.learn(f.status,via);await tick();
    if(disable)route.learn({...f.status,remoteAccess:{version:1,enabled:false}},via);
    else route.close();
    t.mock.timers.tick(30000);await tick();
    assert.equal(calls,1);
  }
});

test('profile access denied ends retries until another status update',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(),route=new f.RemoteRoute(f.host),via=await route.resolve();
  let calls=0;
  f.native.request=async()=>{calls++;return {status:403,body:'{}'};};
  route.learn(f.status,via);await tick();
  t.mock.timers.tick(30000);await tick();
  assert.equal(calls,1);
  assert.deepEqual(f.writes,[]);
  route.close();
});

test('a dead HTTP path recovers while the event socket still looks open without replaying sends',async()=>{
  const f=fixture();
  f.storage.set(f.key,JSON.stringify(f.profile));
  f.status.remoteAccess.acknowledged=true;
  let selected=0,sends=0,checks=0;
  f.native.remoteEndpoint=async()=>++selected===1?f.endpoint:f.host;
  const link=f.open(),stop=link.subscribeEvents({onEvent:()=>{},onState:()=>{},onFailure:assert.fail});
  try{
    await tick();
    const request=f.native.request;
    f.native.request=async(...args)=>{
      if(args[0].endsWith('/chat')){sends++;throw Error('lost response');}
      if(args[0].startsWith(f.endpoint.url)){checks++;throw Error('dead tunnel');}
      return request(...args);
    };
    await assert.rejects(link.rpc('send',[{requestId:'one'}]),/lost response/);
    await tick();
    assert.equal(selected,2);assert.equal(checks,1);assert.equal(sends,1);
    assert.equal(f.channels.at(-1).url,'wss://192.168.1.2:47779/events?after=0');
  }finally{stop();}
});

test('socket loss reconnects immediately and resumes at the last event',async t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const f=fixture(),link=f.open();
  const stop=link.subscribeEvents({onEvent:()=>{},onState:()=>{},onFailure:()=>{}});
  try{
    await tick();
    f.listeners.onMessage({data:JSON.stringify({id:47,channel:'mintbot:changed'})});
    f.listeners.onFailure({message:'ping timeout'});
    t.mock.timers.tick(0);await tick();
    assert.equal(f.channels.length,2);
    assert.match(f.channels.at(-1).url,/after=47$/);
  }finally{stop();}
});

test('a slow remote status check keeps the live socket if the same path is verified again',async()=>{
  const f=fixture();
  f.storage.set(f.key,JSON.stringify(f.profile));
  f.status.remoteAccess.acknowledged=true;
  const link=f.open(),stop=link.subscribeEvents({onEvent:()=>{},onState:()=>{},onFailure:assert.fail});
  try{
    await tick();
    let checks=0;
    const request=f.native.request;
    f.native.request=async(...args)=>{
      if(++checks===1)throw Error('timeout');
      return request(...args);
    };
    assert.equal((await link.status(true)).remoteRoute,true);
    await tick();
    assert.equal(checks,2);
    assert.equal(f.channels.length,1);
  }finally{stop();}
});

test('settings recover an interrupted read once, and never replay a write',async()=>{
  const f=fixture(),link=f.open();
  const stop=link.subscribeEvents({onEvent:()=>{},onState:()=>{},onFailure:assert.fail});
  try{
    await tick();
    const original=f.native.request,attempts={};
    f.native.request=async(...args)=>{
      if(!args[0].endsWith('/chat'))return original(...args);
      const {method}=JSON.parse(args[3]);
      attempts[method]=(attempts[method]??0)+1;
      if(method==='profile'&&attempts[method]===2)return {status:200,body:'{"result":{"name":"MiBo"}}'};
      throw Error('unexpected end of stream on https://127.0.0.1:44473/...');
    };
    assert.equal((await link.rpc('profile')).name,'MiBo');
    await assert.rejects(link.rpc('providers'),/连接中断，未收到主机回执/);
    await assert.rejects(link.rpc('save-profile',[{name:'test'}]));
    await assert.rejects(link.rpc('send',[{requestId:'test'}]));
    assert.deepEqual(attempts,{profile:2,providers:2,'save-profile':1,send:1});
  }finally{stop();}
});

test('only a live chat can recover an interrupted acknowledgement, with the original ID and attachments',async()=>{
  for(const scenario of ['missing','recorded','changed','switched','denied','unavailable','twice','legacy']){
    const f=fixture(),link=f.open(),id=randomUUID(),sent=[];
    const stop=link.subscribeEvents({onEvent:()=>{},onState:()=>{},onFailure:assert.fail});
    try{
      await tick();
      let active=true,views=0;
      const original=f.native.request;
      f.native.request=async(...args)=>{
        if(!args[0].endsWith('/chat'))return original(...args);
        const {method,args:payload}=JSON.parse(args[3]);
        if(method==='send'){
          sent.push(payload[0]);
          if(scenario==='denied')return {status:403,body:'{"error":"denied"}'};
          if(sent.length===1||scenario==='twice')throw Error('unexpected end of stream on https://127.0.0.1:44473/...');
          return {status:200,body:'{"result":"accepted"}'};
        }
        assert.equal(method,'view');views++;
        if(scenario==='switched')active=false;
        if(scenario==='unavailable')throw Error('offline');
        const result={generation:scenario==='changed'?'new':'g',supportsContinuousChat:scenario!=='legacy',
          messages:scenario==='recorded'?[{requestId:id,role:'user'}]:[]};
        return {status:200,body:JSON.stringify({result})};
      };
      const input={requestId:id,text:'hello',attachmentIds:['file'],boundary:{generation:'g',sequence:4}};
      const run=link.deliverChat([input],()=>active);
      if(scenario==='missing')assert.equal(await run,'accepted');
      else if(scenario==='recorded')assert.equal(await run,'recorded');
      else await assert.rejects(run);
      assert.equal(views,scenario==='denied'?0:1);
      assert.deepEqual(sent,['missing','twice'].includes(scenario)?[input,input]:[input]);
    }finally{stop();}
  }
});
