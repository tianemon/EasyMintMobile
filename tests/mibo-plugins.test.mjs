import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";

test("MiBo plugin panel uses the selected host, hides built-ins and edits individual tools",async()=>{
 const source=readFileSync(new URL("../src/screens/MiBoPlugins.tsx",import.meta.url),"utf8");
 const {outputText}=ts.transpileModule(source,{compilerOptions:{jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 const jsx=(type,props)=>({type,props});
 const effects=[],state=[];let index=0;
 const hooks={
  useCallback:fn=>fn,useState:v=>{const k=index++;if(!(k in state))state[k]=v;return [state[k],x=>{state[k]=x}]},
  useRef:v=>{const k=index++;return state[k]??={current:v}},
  useEffect:fn=>{if(!state[index++]){state[index-1]=true;effects.push(fn)}}
 };
 const deps={"../theme/tokens":{space:{s4:16}},"react/jsx-runtime":{jsx,jsxs:jsx,Fragment:"fragment"},react:hooks,
 "react-native":{Modal:"modal",View:"view",ScrollView:"scroll",Pressable:"button",Switch:"switch",StyleSheet:{create:v=>v}},
 "react-native-safe-area-context":{useSafeAreaInsets:()=>({top:0,bottom:0})},
 "../theme/theme-context":{useTheme:()=>({colors:{}}),useThemedStyles:()=>({})},
 "../components/Typography":{Text:"text",TextInput:"input"}};
 const exports={};vm.runInNewContext(outputText,{exports,require:k=>deps[k]??{}});
 const requests=[];
 const item={name:"sample",title:"标签助手",mode:"inherit",description:"按行整理",enabled:true,effective:"direct"};
 const rpc=async(id,method,[request])=>{
   requests.push({id,method,request});
   if(request.change)Object.assign(item,{enabled:request.change.enabled});
   return {generation:"G",revision:5,defaultMode:"direct",code:false,search:false,groups:[
     {source:"local",title:"MiBo 自建",id:"local",enabled:true,mode:"inherit",tools:[item]},
     {source:"builtin",title:"内置工具",id:"builtin",enabled:true,tools:[{...item,title:"内部助手",name:"internal"}]}
   ]}
 };
 const props={rpc,id:"host-A",revision:1};
 const walk=n=>Array.isArray(n)?n.flatMap(walk):n?.props?[n,...walk(n.props.children)]:[];
 const render=()=>{index=0;const nodes=walk(exports.MiBoPlugins(props));const panel=nodes.find(n=>n.type?.name==="Panel");return panel?walk(panel.type(panel.props)):nodes};
 render().find(t=>t.type==="button").props.onPress();
 render();for(const e of effects)e();await new Promise(resolve=>setImmediate(resolve));
 const toggle=title=>render().find(n=>n.type==="switch"&&n.props.accessibilityLabel===title);
 assert.equal(requests[0].method,"plugins");assert.equal(requests[0].id,"host-A");
 assert.ok(!JSON.stringify(render()).includes("内部助手"));
 toggle("显示内置工具").props.onValueChange(true);
 assert.ok(JSON.stringify(render()).includes("内部助手"));
 assert.equal(toggle("内部助手"),undefined);assert.equal(requests.length,1);
 toggle("标签助手").props.onValueChange(false);
 await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(JSON.parse(JSON.stringify(requests[1].request)),{instanceId:"host-A",generation:"G",revision:5,change:{scope:"tool",plugin:"local",name:"sample",enabled:false}});
 assert.equal(toggle("标签助手").props.value,false);
});
