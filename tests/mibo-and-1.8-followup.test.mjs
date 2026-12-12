// Run: npm test
// 1.8.0 跟进：联网搜索来源、定时任务工具文案、消息时间取值、MiBo 配对码解析
//
// 断言里刻意写字面量而不是引用常量：与桌面端跑偏时这里要能红。
import assert from 'node:assert/strict';
import test from 'node:test';
import { presentationFrom, snapshotMessages, WEB_ACCESS_PROVIDER_NAMES } from '../src/session/messages.ts';
import { toolActivity, toolActivityIcon, toolLabel, toolStatus } from '../src/session/tools.ts';
import { parsePairingUri } from '../src/connection/pairing-uri.ts';
import { normalizeMiBoUrl } from '../src/mibo/url.ts';
import { hasReadReceipt, READ_RECEIPT_MS, newestFirst, restoreMiBoDraft, sendArgs } from '../src/mibo/chat-args.ts';
import { attachmentCount, attachmentFormat, base64Bytes, checkAttachmentCount, checkAttachmentSize } from '../src/mibo/attachments.ts';

test('联网搜索来源：只认桌面端白名单里的四个供应商', () => {
  for (const provider of ['deepseek', 'tavily', 'baidu', 'doubao']) {
    assert.deepEqual(presentationFrom({ kind: 'web_search', provider }), { kind: 'web_search', provider });
  }
  // 未知供应商当普通文本（桌面端 tool-presentation.ts 用 find 白名单过滤）
  assert.equal(presentationFrom({ kind: 'web_search', provider: 'bing' }), undefined);
  assert.equal(presentationFrom({ kind: 'web_search' }), undefined);
});

test('联网搜索来源的显示名与桌面端 WEB_ACCESS_PROVIDER_NAMES 同词', () => {
  assert.equal(WEB_ACCESS_PROVIDER_NAMES.deepseek, 'DeepSeek');
  assert.equal(WEB_ACCESS_PROVIDER_NAMES.tavily, 'Tavily');
  assert.equal(WEB_ACCESS_PROVIDER_NAMES.baidu, '百度千帆');
  assert.equal(WEB_ACCESS_PROVIDER_NAMES.doubao, '火山豆包');
});

test('定时任务工具：标签与活动文案取桌面端 zh-CN 的 scheduledTasks.toolLabel / toolDone', () => {
  assert.equal(toolLabel('create_scheduled_task'), '准备定时任务');
  assert.equal(toolStatus('create_scheduled_task'), '准备定时任务');
  assert.equal(toolActivity('create_scheduled_task', { title: '每天九点提醒' }, 'running').text, '准备定时任务 每天九点提醒');
  assert.equal(toolActivity('create_scheduled_task', {}, 'done').text, '定时计划待确认');
  // 图标用自己的名字（桌面端 tool-activity.ts 对这一支返回 icon: name）
  assert.equal(toolActivityIcon('create_scheduled_task'), 'create_scheduled_task');
});

test('其余定时任务工具不再退回「工具」', () => {
  assert.equal(toolLabel('update_scheduled_task'), '修改定时计划');
  assert.equal(toolLabel('read_scheduled_tasks'), '查看定时任务');
  assert.equal(toolLabel('mark_important_update'), '标记重要更新');
});

test('消息时间取值顺序：消息时间戳 → created_at → persisted_at，都没有就不给时间', () => {
  const base = { type: 'user', uuid: 'u1' };
  const withAll = snapshotMessages({
    messages: [{ ...base, message: { role: 'user', content: 'a', timestamp: 3000 }, created_at: 2000, persisted_at: 1000 }],
  });
  assert.equal(withAll[0]?.createdAt, 3000);

  const withCreated = snapshotMessages({
    messages: [{ ...base, message: { role: 'user', content: 'a' }, created_at: 2000, persisted_at: 1000 }],
  });
  assert.equal(withCreated[0]?.createdAt, 2000);

  const withPersisted = snapshotMessages({
    messages: [{ ...base, message: { role: 'user', content: 'a' }, persisted_at: 1000 }],
  });
  assert.equal(withPersisted[0]?.createdAt, 1000);

  // 一个都没有：不能编一个时间当展示值（桌面端 timestampUnavailable 同款）
  const withNone = snapshotMessages({ messages: [{ ...base, message: { role: 'user', content: 'a' } }] });
  assert.equal(withNone[0]?.createdAt, undefined);
});

test('MiBo 码只带电脑地址与端口，认成独立的第三种目标', () => {
  assert.deepEqual(parsePairingUri('easymint://mibo?h=192.168.1.5&p=47778'), { kind: 'mibo', host: '192.168.1.5', port: 47778 });
  // 缺端口或带多余字段都不认
  assert.throws(() => parsePairingUri('easymint://mibo?h=192.168.1.5'));
  assert.throws(() => parsePairingUri('easymint://mibo?h=192.168.1.5&p=47778&x=1'));
});

test('MiBo 地址只收 origin：非 https（回环除外）与带路径的一律拒', () => {
  assert.equal(normalizeMiBoUrl('https://192.168.1.5:47779'), 'https://192.168.1.5:47779');
  assert.equal(normalizeMiBoUrl('http://127.0.0.1:47779'), 'http://127.0.0.1:47779');
  assert.throws(() => normalizeMiBoUrl('http://192.168.1.5:47779'));
  assert.throws(() => normalizeMiBoUrl('https://192.168.1.5:47779/chat'));
  assert.throws(() => normalizeMiBoUrl('https://user:pw@192.168.1.5:47779'));
});

test('send 的参数：主机只收一个对象，args 不得超过两项', () => {
  const args = sendArgs({ generation: 'g1', sequence: 7 }, '  你好  ');
  // 桌面端 miboRequest 是 z.array(z.unknown()).max(2)，send 的 args[0] 还要过 z.record
  assert.equal(args.length, 1);
  assert.equal(typeof args[0], 'object');
  assert.equal(args[0].text, '你好');
  // boundary 缺了主机会判成「对话已更新」，所以必须带上当前的 generation / sequence
  assert.deepEqual(args[0].boundary, { generation: 'g1', sequence: 7 });
  // source 由主机侧剥掉、destination 是 z.never()：都不该出现在这里
  assert.equal('source' in args[0], false);
  assert.equal('destination' in args[0], false);
});

test('消息顺序：主机给旧 → 新，inverted 列表要新 → 旧', () => {
  const fromHost = [{ ref: 'a' }, { ref: 'b' }, { ref: 'c' }];
  assert.deepEqual(newestFirst(fromHost).map((item) => item.ref), ['c', 'b', 'a']);
  // 不能就地翻转：缓存里的 view 还要按主机原顺序留着
  assert.deepEqual(fromHost.map((item) => item.ref), ['a', 'b', 'c']);
});

test('引用回报：replyToNotice 只在有引用时进 boundary', () => {
  const quoted = sendArgs({ generation: 'g1', sequence: 7 }, '收到', { replyToNotice: 'n1' });
  assert.deepEqual(quoted[0].boundary, { generation: 'g1', sequence: 7, replyToNotice: 'n1' });
  // 不引用时不能带这个键：主机会去账本里找它，找不到就整条拒掉
  assert.equal('replyToNotice' in sendArgs({ generation: 'g1', sequence: 7 }, '收到')[0].boundary, false);
});

test('附件口径与桌面端一致：最多 6 个、图片 4MB、文本 16KB', () => {
  assert.equal(attachmentCount, 6);
  checkAttachmentCount(6);
  assert.throws(() => checkAttachmentCount(7), /最多添加 6 个附件/);

  const image = attachmentFormat('photo.png');
  assert.deepEqual(image, { mime: 'image/png', limit: 4 * 1024 * 1024 });
  checkAttachmentSize(4 * 1024 * 1024, image);
  assert.throws(() => checkAttachmentSize(4 * 1024 * 1024 + 1, image), /单张图片不能超过 4 MB/);

  const text = attachmentFormat('notes.md');
  assert.equal(text.limit, 16 * 1024);
  assert.throws(() => checkAttachmentSize(16 * 1024 + 1, text), /单个文档不能超过 16 KB/);

  // 不认识的扩展名一律拒；入口明确是「文件」时连图片也不收
  assert.throws(() => attachmentFormat('a.pdf'), /请选择支持的图片或文档/);
  assert.throws(() => attachmentFormat('a.png', '', 'file'), /TXT、Markdown、CSV、JSON 等支持的文档/);
  assert.throws(() => attachmentFormat('a.gif', 'image/gif', 'image'), /请选择支持的图片文件/);
});

test('base64 字节数要把填充扣掉', () => {
  assert.equal(base64Bytes('AAAA'), 3);
  assert.equal(base64Bytes('AAA='), 2);
  assert.equal(base64Bytes('AA=='), 1);
});

test('发送带草稿附件与本机 requestId', () => {
  const args = sendArgs({ generation: 'g1', sequence: 7 }, '看这个', { attachmentIds: ['a1', 'a2'], requestId: 'r1' });
  assert.deepEqual(args[0].attachmentIds, ['a1', 'a2']);
  assert.equal(args[0].requestId, 'r1');
  // 没有附件时不带这个键（主机按 uuid 数组校验，空数组没有意义）
  assert.equal('attachmentIds' in sendArgs({ generation: 'g1', sequence: 7 }, 'x')[0], false);
  assert.equal('requestId' in sendArgs({ generation: 'g1', sequence: 7 }, 'x')[0], false);
});

test('MiBo 已读与桌面一样：只显示本机新发且主机确认的消息，保留一秒', () => {
  const local = new Set(['1','2']);
  const first = {ref: 'a', requestId:'1', role: 'user', read:true};
  assert.equal(READ_RECEIPT_MS, 1000);
  assert.equal(hasReadReceipt(first, local), true);
  assert.equal(hasReadReceipt({...first, requestId:'old'}, local), false);
  assert.equal(hasReadReceipt({...first, role:'assistant'}, local), false);
  assert.equal(hasReadReceipt({...first, read:false}, local), false);
  assert.equal(hasReadReceipt({...first, ref:'pending:1'}, local), false);
  local.delete('1');
  assert.equal(hasReadReceipt(first, local), false);
});

test('rejected MiBo send restores its text without erasing the next draft', () => {
  assert.equal(restoreMiBoDraft('', 'original'), 'original');
  assert.equal(restoreMiBoDraft('new draft', 'original'), 'original\nnew draft');
  assert.equal(restoreMiBoDraft('new draft', ''), 'new draft');
});

test('exact message quotes reuse desktop ref without rewriting text or mixing quote targets', () => {
  assert.deepEqual(sendArgs({generation:'g1',sequence:12}, '请展开', {
    replyToRef:'msg:123', replyToNotice:'old-notice', requestId:'r1',
  }), [{text:'请展开', requestId:'r1', boundary:{generation:'g1',sequence:12,replyToRef:'msg:123'}}]);
});
