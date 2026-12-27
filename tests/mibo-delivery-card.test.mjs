import test from 'node:test';
import assert from 'node:assert/strict';
import {deliveryLabel,deliverySize,singleFlight,isPhotoAttachment} from '../src/mibo/delivery-card.ts';
import {readFileSync} from 'node:fs';
test('file card uses a basename and real extension without assuming text for unknown files',()=>{
  assert.deepEqual(deliveryLabel('folder/交付.第二版.PDF'),{name:'交付.第二版.PDF',type:'PDF 文件'});
  assert.deepEqual(deliveryLabel('D:\\folder\\README'),{name:'README',type:'文件'});
});
test('preview and save can share a single acquisition; failures do not poison retries',async()=>{
  const once=singleFlight(); let attempts=0;
  const first=once('A',async()=>{attempts++;throw new Error('offline')});
  const second=once('A',async()=>{throw Error('unexpected')});
  assert.equal(first,second);
  await assert.rejects(first,/offline/);
  assert.equal(await once('A',async()=>{attempts++;return 'cache-uri'}),'cache-uri');
  assert.equal(attempts,2);
});
const src=readFileSync(new URL('../modules/mibo-link/android/src/main/java/expo/modules/mibolink/MiBoLinkModule.kt',import.meta.url),'utf8');
test('viewer receives read permission only; no sharing or public export from preview',()=>{
  const viewer=src.split('AsyncFunction("previewDownloadedFile")')[1].split('AsyncFunction("saveDownloadedFile")')[0];
  assert.match(viewer,/cachedDelivery/);assert.match(viewer,/ACTION_VIEW/);assert.match(viewer,/FLAG_GRANT_READ_URI_PERMISSION/);
  assert.doesNotMatch(viewer,/WRITE_URI_PERMISSION|ACTION_SEND|Downloads\.EXTERNAL_CONTENT_URI/);
});
test('public saves insert scoped Downloads entries and remove unfinished outputs',()=>{
  const save=src.split('AsyncFunction("saveDownloadedFile")')[1].split('OnActivityResult')[0];
  assert.match(save,/resolver\.insert\(android.provider.MediaStore.Downloads.EXTERNAL_CONTENT_URI/);
  assert.match(save,/IS_PENDING, 1/);assert.match(save,/IS_PENDING, 0/);assert.match(save,/resolver\.delete\(dest/);
});
import ts from 'typescript';
import vm from 'node:vm';
test('actual attachment component renders one truncated filename, type below, and distinct preview/save handlers',()=>{
  const screen=readFileSync(new URL('../src/screens/MiBoChat.tsx',import.meta.url),'utf8');
  const card=screen.slice(screen.indexOf('  const delivery = '),screen.indexOf("  if (message.role",screen.indexOf('  const delivery = ')));
  const js=ts.transpileModule(card,{compilerOptions:{jsx:ts.JsxEmit.React, target:ts.ScriptTarget.ES2022}}).outputText;
  const events=[];
  const el=vm.runInNewContext(js+'\ndelivery({id:"a", path:"folder/很长的名字.pdf",size:1024})',{
    isPhotoAttachment, deliveryLabel, deliverySize, Pressable:'Pressable',Text:'Text',styles:{},onOpenDelivery:id=>events.push('preview:'+id),onSaveDelivery:id=>events.push('save:'+id),
    React:{createElement:(type,props,...children)=>({type,props,children})}
  });
  assert.equal(el.type,'Pressable');
  assert.equal(el.children[0].props.numberOfLines,1);assert.equal(el.children[0].props.ellipsizeMode,'tail');
  assert.equal(el.children[0].children[0],'很长的名字.pdf');assert.equal(el.children[1].children.join(''),'PDF 文件 · 1 KB');
  assert.deepEqual(events,[], 'rendering metadata must not acquire the file');
  el.props.onPress();el.props.onLongPress();el.props.onAccessibilityAction({nativeEvent:{actionName:'save'}});
  assert.deepEqual(events,['preview:a','save:a','save:a']);
  // Verify RN's installed gesture implementation suppresses the short press after a held touch.
  const rn=readFileSync(new URL('../node_modules/react-native/Libraries/Pressability/Pressability.js',import.meta.url),'utf8');
  assert.match(rn,/onLongPress != null && prevState === 'RESPONDER_ACTIVE_LONG_PRESS_IN'/);
  assert.match(rn,/if \(!isPressCanceledByLongPress\) \{[\s\S]{0,450}onPress\(event\)/);
});

test('file sizes are readable metadata, including empty and unknown values',()=>{
  for(const [input,expected] of [[undefined,'大小未知'],[NaN,'大小未知'],[Infinity,'大小未知'],[-1,'大小未知'],[0,'0 B'],[12,'12 B'],[1024,'1 KB'],[1536,'1.5 KB'],[1048576,'1 MB'],[1073741824,'1 GB']]) assert.equal(deliverySize(input),expected);
});
test('all delivery types use explicit card actions; no receipt-render download',()=>{
 const chat=readFileSync(new URL('../src/screens/MiBoChat.tsx',import.meta.url),'utf8');
 assert.doesNotMatch(chat,/open-delivery|delivery-info|MiBoLinkNative\.download|saveDelivery\(/);
 assert.match(chat,/onPress=\{\(\) => onOpenDelivery\?\.\(file.id\)\}/);
 assert.match(chat,/onLongPress=\{\(\) => onSaveDelivery\?\.\(file.id\)\}/);
 const screen=readFileSync(new URL('../src/screens/MiBoScreen.tsx',import.meta.url),'utf8');
 assert.match(screen,/const openDelivery = useCallback/);
 assert.match(screen,/const delivery = await mibo.openDelivery\(id\)/);
 const link=readFileSync(new URL('../src/mibo/link.ts',import.meta.url),'utf8');
 assert.match(link,/Validate the receipt with this paired host even on a cache hit/);
 assert.match(link,/file.name,file.size,file.sha256/);
});

import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const deliveryModule = ts.transpileModule(readFileSync(new URL('../src/mibo/delivery.ts', import.meta.url), 'utf8'), {
  compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}
}).outputText;
function withDeliveryCache() {
  const files=new Map(), reads=[], exports=[];
  const fs={
    cacheDirectory:'cache://', EncodingType:{Base64:'base64',UTF8:'utf8'},
    writeAsStringAsync:async(uri,value,options)=>files.set(uri,Buffer.from(value,options.encoding)),
    readAsStringAsync:async(uri,options)=>{
      reads.push(options);
      const bytes=files.get(uri);assert.ok(bytes);
      if (options.encoding==="utf8") return bytes.toString("utf8");
      return bytes.subarray(options.position,options.position+options.length).toString(options.encoding);
    },
  };
  const mocked={
    './delivery-card':{isPhotoAttachment},'expo-file-system/legacy':fs,'base64-js':require('base64-js'),'expo-sharing':{},
    'react-native':{Platform:{OS:'android'}},'../../modules/mibo-link':{__esModule:true,default:{saveDownloadedFile:(uri,name)=>exports.push({name,data:files.get(uri)})}},
  };
  const api={};
  vm.runInNewContext(deliveryModule,{exports:api,require:name=>mocked[name],TextDecoder});
  return {api,files,reads,exports};
}
test('legacy empty base64 is a cacheable, exportable zero-byte file; absent bytes are not',async()=>{
  const {api, files, exports}=withDeliveryCache();
  const uri=await api.saveDelivery({name:'empty.log',base64:''});
  assert.equal(files.get(uri).length,0);
  assert.equal((await api.readDeliveryText(uri)).text,'');
  await api.exportDelivery(uri,'empty.log');
  assert.equal(exports[0].data.length,0);
  await assert.rejects(api.saveDelivery({name:'missing.log'}),/内容不可用/);
  assert.equal(files.size,1);
});
test('large previews read a bounded prefix without splitting UTF-8; exporting uses all original bytes',async()=>{
  const {api,files,reads,exports}=withDeliveryCache();
  const limit=64*1024, payload='a'.repeat(limit-1)+'猫abc'.repeat(10000);
  const uri='cache://proof';
  files.set(uri,Buffer.from(payload));
  const preview=await api.readDeliveryText(uri);
  assert.equal(preview.truncated,true);
  assert.equal(preview.text,'a'.repeat(limit-1));
  assert.equal(reads[0].length,limit+1);assert.equal(reads[0].position,0);
  await api.exportDelivery(uri,'big.md');
  assert.equal(exports[0].data.toString(),payload);
  files.set(uri,Buffer.from('a'.repeat(limit-3)+'猫'));
  const exact=await api.readDeliveryText(uri);
  assert.equal(exact.truncated,false);assert.equal(exact.text,files.get(uri).toString());
});

test('ordinary and generated images use the same inline preview, with a fallback for other files',()=>{
  const screen=readFileSync(new URL('../src/screens/MiBoChat.tsx',import.meta.url),'utf8');
  const card=screen.slice(screen.indexOf('  const delivery = '),screen.indexOf('  if (message.role',screen.indexOf('  const delivery = ')));
  const js=ts.transpileModule(card,{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022}}).outputText;
  const render=(name,loadGenerated)=>vm.runInNewContext(js+'\ndelivery({id:"abc",path:name})',{
    name,isPhotoAttachment,deliveryLabel,deliverySize,loadGenerated,GeneratedPhoto:'GeneratedPhoto',
    React:{createElement:(type,props)=>({type,props})},Pressable:'Pressable',Text:'Text',styles:{},
    onOpenDelivery:()=>{},onSaveDelivery:()=>{}
  });
  const name='mibo-image-11111111-1111-4111-8111-111111111111.png';
  const load=()=>{};
  assert.equal(render(name,load).type,'GeneratedPhoto');
  assert.equal(render(name,undefined).type,'Pressable');
  for (const path of ['receipt.png','folder/普通照片.JPEG','shot.webp','image.HEIC','image.gif']) {
    assert.equal(render(path,load).type,'GeneratedPhoto');
    assert.equal(render(path,undefined).type,'Pressable');
    assert.equal(withDeliveryCache().api.deliveryKind(path),'image');
  }
  assert.equal(render('receipt.png.pdf',load).type,'Pressable');
});

test('HTML and HTM open as full pages, and saving still uses the unchanged file',async()=>{
  const {api, files, reads, exports}=withDeliveryCache();
  for(const name of ['行程.html','REPORT.HTM','foo.bar.HtMl']) assert.equal(api.deliveryKind(name),'html');
  for(const name of ['x.html.txt','test.md','test.js']) assert.equal(api.deliveryKind(name),'text');
  const html='<p>杭州</p>'+' '.repeat(65537)+'<script>document.title="末尾"</script>';
  files.set('cache://html',Buffer.from(html));
  assert.equal(await api.readDeliveryHtml('cache://html'),html);
  assert.equal(reads[0].length,undefined);
  await api.exportDelivery('cache://html','报表.html');
  assert.equal(exports[0].data.toString(),html);
});

test('mobile photo stack shows three, expands on the count and collapses without losing image order',()=>{
  const screen=readFileSync(new URL('../src/screens/MiBoChat.tsx',import.meta.url),'utf8');
  const source=screen.slice(screen.indexOf('function PhotoGrid('),screen.indexOf('const MiBoSentAttachments'));
  const js=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.React,target:ts.ScriptTarget.ES2022}}).outputText;
  let expanded=false;
  const grid=vm.runInNewContext(js+'\nPhotoGrid',{
    useState:()=>[expanded,v=>{expanded=v;}],useWindowDimensions:()=>({width:360}),chatInset:12,
    makeStyles:()=>{},useThemedStyles:()=>({}),View:'view',Pressable:'button',Text:'text',
    React:{createElement:(type,props,...children)=>({type,props,children})},
  });
  const seen=[];
  const draw=(count)=>{
    seen.length=0;
    return grid({count,outgoing:false,render:i=>{seen.push(i);return i;}});
  };
  const buttons=n=>Array.isArray(n)?n.flatMap(buttons):n?.type==='button'?[n]:n?.children?buttons(n.children):[];
  assert.equal(buttons(draw(3)).length,0);
  const [more]=buttons(draw(6));
  assert.deepEqual(seen,[0,1,2]);
  assert.equal(more.props.accessibilityLabel,'展开全部 6 张图片');
  more.props.onPress();
  const [less]=buttons(draw(6));
  assert.deepEqual(seen,[0,1,2,3,4,5]);
  less.props.onPress();
  draw(6);
  assert.deepEqual(seen,[0,1,2]);
});
