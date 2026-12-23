import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {readTodos,writeTodo,toggleTodo,todoTextChange} from '../src/mibo/todos.ts';

const first={id:'fixture-todo',text:'更新发布记录',completed:false,revision:2,createdAt:1,updatedAt:2};
test('phone lists, marks completed and edits the same host row using the existing RPC, then rereads the same revision',async()=>{
  let current=first;
  const calls=[];
  const rpc=async(method,args)=>{
    calls.push([method,args]);
    if(method==='list-todos')return [current];
    const [change]=args;
    return current={...current,...('text'in change?{text:change.text}:{completed:change.completed}),revision:current.revision+1};
  };
  assert.deepEqual(await readTodos(rpc),[first]);
  const completed=await writeTodo(rpc,toggleTodo(first));
  assert.deepEqual(completed,{...first,revision:3,completed:true});
  const edited=await writeTodo(rpc,todoTextChange('  补发布记录  ',completed));
  assert.deepEqual(await readTodos(rpc),[edited]);
  assert.deepEqual(calls,[
    ['list-todos',undefined],
    ['mutate-todo',[{action:'update',id:first.id,revision:2,completed:true}]],
    ['mutate-todo',[{action:'update',id:first.id,revision:3,text:'补发布记录'}]],
    ['list-todos',undefined],
  ]);
});
test('normalizes a new todo, preserves the original revision on conflict and never retries a write without the user',async()=>{
  assert.deepEqual(todoTextChange('  新条目  '),{action:'create',text:'新条目'});
  assert.equal(todoTextChange('x'.repeat(2001),first)?.text.length,2001);
  for(const value of ['  ',first.text])assert.equal(todoTextChange(value,first),undefined);
  let attempts=0;
  await assert.rejects(writeTodo(async(_method,[change])=>{
    attempts++;
    assert.equal(change.revision,first.revision);
    throw new Error('该待办已被修改，请刷新后再试。');
  },todoTextChange('修改',first)),/刷新后再试/);
  assert.equal(attempts,1);
});
test('an unbound or incorrect host receipt cannot silently show an empty list or confirm a mutation',async()=>{
  await assert.rejects(readTodos(()=>undefined),/检查连接/);
  await assert.rejects(writeTodo(()=>undefined,toggleTodo(first)),/有效的保存回执/);
  await assert.rejects(writeTodo(async()=>({...first,id:'wrong'}),toggleTodo(first)),/有效的保存回执/);
});
test('mobile keeps its two left header actions and mirrors the desktop list-bot geometry',()=>{
  const screen=readFileSync(new URL('../src/screens/MiBoScreen.tsx',import.meta.url),'utf8');
  const icons=readFileSync(new URL('../src/components/icons.tsx',import.meta.url),'utf8');
  assert.match(screen,/left=\{<>[\s\S]*label="待办"[\s\S]*label="任务"/);
  assert.match(screen,/rpc=\{phoneRpc\}[\s\S]*supportsTodos/);
  const header=readFileSync(new URL('../src/components/Header.tsx',import.meta.url),'utf8');
  const devices=readFileSync(new URL('../src/screens/HomeScreen.tsx',import.meta.url),'utf8');
  assert.match(header,/<GearIcon[^>]*strokeWidth=\{2\}/);
  assert.match(header,/<HeaderAction label="设置"[^>]*chatIcon=\{settingsIcon\}/);
  for (const view of [screen,devices]) assert.doesNotMatch(view,/settingsIconStrokeWidth/);
  assert.match(devices,/<FloatingHeader[^>]*onOpenSettings=/);
  assert.match(icons,/function TasksIcon[\s\S]*M16\.5 12V8\.5H14[\s\S]*M21 15\.75h1\.5/);
});
