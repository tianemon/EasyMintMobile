import test from 'node:test';
import assert from 'node:assert/strict';
import {buildVoiceSeed} from '../src/mibo/live-seed.ts';

test('prioritizes exact recent pair, preserves head and tail and budgets speech',()=>{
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
  assert.match(texts[1],/^答案开头.*未载入.*答案末尾标记$/s);
  assert.ok(!texts.join().includes('镜像不可重复'));
  assert.ok(texts.reduce((total,text)=>total+Buffer.byteLength(text),0)<=20_000);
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

test('bounded estimate handles English, Chinese, and mixed glyphs without broken Unicode',()=>{
  const size=cp=>/^[A-Za-z0-9 ]$/.test(cp)?2:cp.codePointAt(0)<128?4:
    cp.codePointAt(0)>=0x4e00&&cp.codePointAt(0)<=0x9fff?5:cp.codePointAt(0)>0xffff?16:8;
  for(const piece of ['We discussed the regular rollout and tests recently.','讨论语音如何接上历史上下文。','🌗字⚙️+[]%٣Ă\u0300']){
    const messages=Array.from({length:80},(_,i)=>({timestamp:i,role:i%2?'user':'assistant',text:piece.repeat(100)}));
    const result=buildVoiceSeed(messages,[]);
    const texts=result.map(row=>row.content[0].text);
    assert.ok(result.length<=56);
    assert.ok(texts.reduce((n,s)=>n+Buffer.byteLength(s),0)<=20_000);
    assert.ok(texts.reduce((n,s)=>n+64+Array.from(s).reduce((m,cp)=>m+size(cp),0),0)<=7200*4);
    assert.ok(texts.every(s=>s.isWellFormed()));
  }
});
