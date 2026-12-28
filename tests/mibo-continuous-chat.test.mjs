import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatOutbox, miboComposerAction, withPendingChatMessages } from '../src/mibo/chat-outbox.ts';
import { sendArgs } from '../src/mibo/chat-args.ts';
const draft = (id, text, attachments = []) => ({
  id, text, attachments, timestamp:12345,
  args:sendArgs({generation:'g',sequence:7},text,{requestId:id,attachmentIds:attachments.map(a=>a.id),replyToNotice:'notice-1'}),
});
const tick = () => new Promise(resolve => setImmediate(resolve));

test('busy host opts into continuous sending, old host keeps its stop interaction', () => {
  for (const busy of [true,false]) {
    assert.equal(miboComposerAction(true,busy,true,false),'send');
    assert.equal(miboComposerAction(true,busy,false,false),'disabled');
    assert.equal(miboComposerAction(true,busy,true,true),'disabled');
  }
  for (const old of [undefined,false,'true']) {
    assert.equal(miboComposerAction(old,true,false,false),'stop');
    assert.equal(miboComposerAction(old,true,true,false),'send');
    assert.equal(miboComposerAction(old,true,false,true),'disabled');
  }
});

test('two followups are immediately visible, go to the host in order before the original reply finishes', async () => {
  const box=new ChatOutbox(), calls=[], a={id:'a',name:'hello.txt'};
  let firstReceipt; const first=new Promise(resolve=>firstReceipt=resolve);
  const transport=async ([envelope])=>{calls.push(envelope);return calls.length===1?first:'recorded';};
  const p=box.enqueue(draft('one','first',[a]),transport);
  assert.deepEqual(box.available([a]),[]);
  const q=box.enqueue(draft('two','second',box.available([a])),transport);
  assert.deepEqual(box.snapshot().map(r=>r.status),['pending','pending']);
  await tick(); assert.deepEqual(calls.map(m=>m.requestId),['one']);
  firstReceipt('accepted');assert.ok(await p);assert.ok(await q);
  assert.deepEqual(calls.map(m=>[m.requestId,m.text,m.attachmentIds]),[['one','first',['a']],['two','second',undefined]]);
  assert.deepEqual(box.snapshot().map(r=>r.status),['received','received']);
  box.reconcile(new Set(['one','two']));assert.deepEqual(box.snapshot(),[]);
});

test('lost receipt retries the exact envelope only once; no guessed acceptance or text regeneration',async()=>{
  const box=new ChatOutbox(), calls=[], one=draft('original','followup',[{id:'a',name:'a.pdf'}]);
  assert.equal(await box.enqueue(one,async args=>{calls.push(args);throw Error('timeout');}),false);
  assert.equal(box.snapshot()[0].text,one.text);assert.equal(box.snapshot()[0].status,'failed');
  let reply;const pending=new Promise(resolve=>reply=resolve);
  const p=box.retry(one.id,async args=>{calls.push(args);return pending;});
  assert.equal(await box.retry(one.id,async()=>assert.fail('duplicate retry')),false);
  await tick();reply('recorded');assert.ok(await p);assert.deepEqual(calls,[one.args,one.args]);
  box.reconcile(new Set([one.id]));assert.equal(box.snapshot().length,0);
});

test('reconnect with authoritative receipt suppresses an uncertain or queued retry',async()=>{
  const box=new ChatOutbox();
  const gone=box.enqueue(draft('x','old'),async()=>{throw Error('disconnected');});assert.equal(await gone,false);
  const retry=box.retry('x',async()=>assert.fail('receipt reconciled; no extra RPC'));
  box.reconcile(new Set(['x'])); assert.ok(await retry);
  assert.equal(await box.retry('x',async()=>assert.fail('never called')),false);
});

test('quote is visible on the first queued frame, survives retry, and is replaced by the host without a duplicate', async () => {
  const box = new ChatOutbox();
  const quote = {ref:'g:old',role:'assistant',text:'original excerpt'};
  const draftRow = {...draft('reply','new text'),quote,
    args:sendArgs({generation:'g',sequence:7},'new text',{requestId:'reply',replyToRef:quote.ref})};
  const send = box.enqueue(draftRow, async ([wire]) => {
    assert.equal(wire.boundary.replyToRef, quote.ref);
    assert.equal(JSON.stringify(wire).includes(quote.text), false);
    throw Error('offline');
  });
  assert.deepEqual(withPendingChatMessages([],box.snapshot())[0].quote,quote);
  assert.equal(await send,false);
  const retry = box.retry('reply',async () => 'accepted');
  assert.deepEqual(withPendingChatMessages([],box.snapshot())[0].quote,quote);
  assert.equal(await retry,true);
  const canonical = {ref:'g:new',role:'user',text:draftRow.text,requestId:'reply',timestamp:12345,
    quote:{...quote,text:'host excerpt'}};
  assert.deepEqual(withPendingChatMessages([canonical],box.snapshot()),[canonical]);
  box.reconcile(new Set(['reply']));
  assert.deepEqual(withPendingChatMessages([canonical],box.snapshot()),[canonical]);
});

test('a failed phone message stays between its original neighbours across later desktop and phone sends',async()=>{
  const box=new ChatOutbox();
  const old={...draft('old','失败消息'),timestamp:20};
  await box.enqueue(old,async()=>{throw Error('未确认送达')});
  const live=[
    {ref:'desktop',role:'user',requestId:'d',timestamp:30},
    {ref:'prior',role:'assistant',timestamp:10},
  ];
  await box.enqueue({...draft('new','新消息'),timestamp:40},async()=>'accepted');
  const refs=()=>withPendingChatMessages(live,box.snapshot()).map(m=>m.ref);
  assert.deepEqual(refs(),['pending:new','desktop','pending:old','prior']);
  await box.retry('old',async()=>'recorded');
  assert.deepEqual(refs(),['pending:new','desktop','pending:old','prior']);
  live.unshift({ref:'delivered',role:'user',requestId:'old',timestamp:50});
  assert.deepEqual(refs(),['delivered','pending:new','desktop','prior']);
});
