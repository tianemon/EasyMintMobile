import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVoiceSeed} from '../src/mibo/live-seed.ts';

test('prioritizes exact recent pair, keeps full speech and all message text',()=>{
  const messages=[
    {ref:'q',role:'user',timestamp:1,text:'最近的文字问题',requestId:'request'},
    {ref:'a',role:'assistant',timestamp:2,text:'答案开头'+'字'.repeat(2000)+'答案末尾标记',replyToRequestId:'request'},
    {ref:'notice',role:'assistant',timestamp:3,text:'运行结果',noticeId:'n'},
  ];
  const rows=Array.from({length:100},(_,i)=>({timestamp:10+i,role:i%2?'user':'assistant',callId:'same',
    start:i*2000,end:i*2000+1,text:'旧语音'+'文'.repeat(800)}));
  rows.push({timestamp:200,role:'user',text:'镜像不可重复',mirrored:true,canonicalRequestId:'request'});
  const texts=buildVoiceSeed(messages,rows).map(row=>row.content[0].text);
  assert.equal(texts[0],'最近的文字问题');
  assert.equal(texts[1],messages[1].text);
  assert.ok(!texts.join().includes('镜像不可重复'));
  assert.ok(!texts.includes('运行结果'));
  assert.equal(texts.length,102);
});

test('merges neighboring speech only within the same call and without jumping over chat',()=>{
  const rows=[
    {timestamp:1,role:'user',callId:'one',start:0,end:1,text:'刚刚'},
    {timestamp:2,role:'user',callId:'one',start:1,end:2,text:'说到'},
    {timestamp:4,role:'user',callId:'one',start:2,end:3,text:'后面'},
    {timestamp:5,role:'user',callId:'two',start:0,end:1,text:'另一通'},
  ];
  const texts=buildVoiceSeed([{timestamp:3,role:'assistant',text:'中间文字'}],rows).map(row=>row.content[0].text);
  assert.deepEqual(texts,['刚刚说到','中间文字','后面','另一通']);
});

test('reads complete English, Chinese, and mixed glyphs without broken Unicode',()=>{
  for(const piece of ['We discussed the regular rollout and tests recently.','讨论语音如何接上历史上下文。','🌗字⚙️+[]%٣Ă\u0300']){
    const messages=Array.from({length:80},(_,i)=>({timestamp:i,role:i%2?'user':'assistant',text:piece.repeat(100)}));
    const result=buildVoiceSeed(messages,[]);
    const texts=result.map(row=>row.content[0].text);
    assert.deepEqual(texts,messages.map(m=>m.text));
    assert.ok(texts.every(s=>s.isWellFormed()));
  }
});

test('legacy OpenAI startup keeps the question when only the answer exceeds capacity',async()=>{
  const {legacyVoiceContinuation}=await import('../src/mibo/live-seed.ts');
  const legacyVoiceInput=(...args)=>legacyVoiceContinuation(...args).input;
  const messages=Array.from({length:140},(_,i)=>({timestamp:i,role:i%2?'assistant':'user',replyToRequestId:'q',text:'test'+i}));
  const result=legacyVoiceInput(messages,[],'openai');
  assert.equal(result.length,40);
  assert.equal(result[0].role,'user');
  assert.equal(legacyVoiceInput(messages,[],'qwen').length,40);
  const single=messages.map((m,i)=>({...m,role:i?'assistant':'user'}));
  assert.equal(legacyVoiceInput(single,[],'openai').length,1);
  assert.equal(legacyVoiceInput(single,[],'qwen').length,140);
  messages[139].text='字'.repeat(5000);
  const partial=legacyVoiceContinuation(messages,[],'openai');
  assert.equal(partial.overflow,true);
  assert.deepEqual(partial.input.map(m=>m.content[0].text),['test138']);
  messages[138].text='问'.repeat(5000);
  assert.deepEqual(legacyVoiceContinuation(messages,[],'openai'),{input:[],partial:true,overflow:true});
});

test('older hosts send only direct dialogue, never stages, reports or attachment labels',async()=>{
 const {legacyVoiceContinuation}=await import('../src/mibo/live-seed.ts');
  const legacyVoiceInput=(...args)=>legacyVoiceContinuation(...args).input;
 const messages=[
  {role:'user',ref:'g:input/q',text:'看看图片',imageCount:1},
  {role:'assistant',ref:'g:pi/x/step',text:'我先看看'},
  {role:'assistant',ref:'g:pi/x/answer',replyToRequestId:'q',text:'图片里有树'},
  {role:'assistant',ref:'g:delivery/r',noticeId:'r',text:'任务完成'},
  {role:'user',ref:'g:input/empty',text:'',imageCount:1},
 ].map((m,timestamp)=>({...m,timestamp}));
 assert.deepEqual(legacyVoiceInput(messages,[],'qwen').map(row=>row.content[0].text),['看看图片','图片里有树']);
});
