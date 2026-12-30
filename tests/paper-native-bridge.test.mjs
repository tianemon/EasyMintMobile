import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const file=readFileSync(new URL("../src/screens/MiBoPaper.tsx",import.meta.url),"utf8");
const source=file.slice(file.indexOf("  async function onMessage("),file.indexOf('  if ((section !== "schedule" && (!client'));
const js=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText;

async function route(section,action,assets,connected=true,fail=false,features={scheduleList:true}) {
  const events=[],requests=[],picks=[],pc=[],deleted=[];
  const input=Object.fromEntries(assets.map(f=>[f.uri,Buffer.from(f.text)]));
  const onMessage=vm.runInNewContext(js+'\nonMessage',{
    section, partSize:3, randomUUID:()=>String(requests.length),
    DocumentPicker:{getDocumentAsync: async opts=>{picks.push(opts);return {canceled:!assets.length,assets}}},
    FileSystem:{
      EncodingType:{Base64:'base64'},cacheDirectory:'file:///cache/',deleteAsync:async uri=>deleted.push(uri),
      getInfoAsync:async uri=>({exists:true,isDirectory:false,size:input[uri].length}),
      readAsStringAsync:async (uri,{position,length})=>input[uri].subarray(position,position+length).toString('base64')
    },
    emit:value=>events.push(value),
    client:{command:async cmd=>{if(fail)throw Error("offline");requests.push(cmd)}},
    computer:connected?{command:async name=>{
      pc.push(name);
      return name==='capability.models' ? {features} : [{title:"sample"}];
    }}:undefined
  });
  await onMessage({nativeEvent:{data:JSON.stringify({type:"command",action,id:1})}});
  return {requests,picks,pc,deleted,result:events.at(-1)};
}

test('library uses the system document picker and sends original bytes in chunks including empty files',async()=>{
  const action={type:'pick-files',dir:'收件'};
  const {requests,picks,result}=await route('library',action,[{uri:'a',name:'资料.pdf',text:'1234567'},{uri:'b',name:'空.txt',text:''}]);
  assert.equal(picks[0].type,'*/*');
  assert.equal(picks[0].multiple,true);
  assert.equal(result.error,undefined);
  const sent=requests.map(r=>r.query.input);
  assert.deepEqual(sent.map(e=>e.offset),[0,3,6,0]);
  assert.equal(sent[0].path,'收件/资料.pdf');
  assert.equal(sent.at(-1).size,0);
  assert.equal(Buffer.concat(sent.map(e=>Buffer.from(e.data,'base64'))).toString(),'1234567');
  assert.equal((await route('library',action,[])).requests.length,0);
  assert.equal((await route('journal',action,[])).picks.length,0);
  assert.equal((await route('library',action,[{uri:'a',name:'../bad',text:'a'}])).requests.length,0);
});

test('computer summaries are read only by the schedules page through the connected computer',async()=>{
  const action={type:'computer-plans'};
  const {requests,pc,result}=await route('schedule',action,[]);
  assert.deepEqual(pc,['capability.models','schedule.list']);
  assert.equal(requests.length,0);
  assert.equal(result.value[0].title,'sample');
  assert.equal((await route('library',action,[])).pc.length,0);
  assert.ok((await route('schedule',action,[],false)).result.error);
});

test('old computers never receive unknown schedule commands that would close the connection',async()=>{
  const {pc,result}=await route('schedule',{type:'computer-plans'},[],true,false,{sessionView:true});
  assert.deepEqual(pc,['capability.models']);
  assert.match(result.error,/更新电脑端/);
});

test("cleans the entire picker batch on success and failure without touching external paths", async()=>{
  const action={type:"pick-files",dir:""};
  const paths=["file:///cache/DocumentPicker/a.pdf","file:///cache/DocumentPicker/b.",
    "file:///cache/DocumentPicker/../other","file:///original/doc.pdf","content://provider/file"];
  for(const fail of [false,true]){
    const result=await route("library",action,paths.map(uri=>({uri,name:"x.pdf",text:"text"})),true,fail);
    assert.deepEqual(result.deleted,paths.slice(0,2));
    assert.equal(result.result.error,fail?"Error: offline":undefined);
  }
});
