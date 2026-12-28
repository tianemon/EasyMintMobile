import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { attachmentFormat, checkAttachmentSize } from '../src/mibo/attachments.ts';

test('documents includes each text format accepted by the host, even if Android reports a generic MIME', () => {
  for (const name of ['说明.TXT','README.md','sheet.csv','data.json','export.tsv']) {
    const format = attachmentFormat(name, 'application/octet-stream', 'file');
    assert.equal(format.limit, 16 * 1024);
    assert.throws(() => checkAttachmentSize(16 * 1024 + 1, format), /文档/);
  }
  for (const name of ['installer.apk','archive.zip','photo.jpg','report.pdf','draft.docx']) {
    assert.throws(() => attachmentFormat(name, 'application/octet-stream', 'file'), /文档/);
  }
});

test('mobile attachment menu gives the two labels separate liquid surfaces', () => {
  const composer = readFileSync(new URL('../src/components/MiBoComposer.tsx', import.meta.url), 'utf8');
  assert.match(composer, /\['图片', '文档'\] as const\).map[\s\S]*?<Glass variant="liquid"/);
  assert.doesNotMatch(composer, />文本文件</);
});

test('MiBo turn glow shares the edge with the glass and renders only above it', () => {
  const composer = readFileSync(new URL('../src/components/MiBoComposer.tsx', import.meta.url), 'utf8');
  assert.match(composer, /setEdgeInset\(Math\.min\(COMPOSER_RADIUS, width \/ 2, height \/ 2\)\)/);
  assert.match(composer, /left: edgeInset, right: edgeInset/);
  assert.match(composer, /frame: \{ marginTop: -TURN_GLOW_HEIGHT, paddingTop: TURN_GLOW_HEIGHT \}/);
  assert.match(composer, /line: \{ position: 'absolute', top: TURN_EDGE_OVERLAP, height: TURN_GLOW_HEIGHT \}/);
  assert.match(composer, /<View style=\{turnStyle.frame\}>\s*<OwnTurnLine[^>]+\/>\s*<View style=\{styles.card\}/);
  assert.match(composer, /fade\(0, 980\), Animated.delay\(120\), fade\(1, 1120\)/);
  assert.match(composer, /const TURN_GLOW_HEIGHT = 6;/);
  assert.match(composer, /const TURN_EDGE_OVERLAP = 1;/);
  assert.match(composer, /offset="2\.5%" stopColor="white" stopOpacity=\{0\.28\}/);
  assert.match(composer, /offset="97\.5%" stopColor="white" stopOpacity=\{0\.28\}/);
  assert.match(composer, /A50 \$\{rise\} 0 0 1 100 \$\{TURN_GLOW_HEIGHT\} Z/);
  assert.match(composer, /rise: TURN_GLOW_HEIGHT \* \(1 - i \/ TURN_ARC_STEPS\)/);
  assert.doesNotMatch(composer, /TURN_GLOW_CANVAS|RadialGradient/);
});

test('MiBo selects XLSX including generic MIME without relaxing limits on other documents', () => {
  const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  const picker = readFileSync(new URL('../src/mibo/pick.ts', import.meta.url), 'utf8');
  assert.ok(picker.includes(mime));
  for (const type of [mime, 'application/octet-stream']) {
    const format = attachmentFormat('销售.XLSX', type, 'file');
    assert.equal(format.workbook, true);
    checkAttachmentSize(4 * 1024 * 1024, format);
    assert.throws(() => checkAttachmentSize(4 * 1024 * 1024 + 1, format), /XLSX/);
  }
  assert.throws(() => attachmentFormat('macro.xlsm', mime, 'file'));
  assert.throws(() => attachmentFormat('report.xlsx', mime, 'image'));
});

test('MiBo keeps the add button and input position through disconnect and reconnect', async () => {
  const { component, nodes } = await import('./composer-fixture.mjs');
  const render = component('components/MiBoComposer', 'MiBoComposer', {
    overrides: { '../mibo/chat-outbox': { miboComposerAction: () => 'disabled' } },
  });
  const props = { draft: '', busy: false, onAddImage() {}, onAddFile() {} };
  const row = sendDisabled => {
    const tree = nodes(render({ ...props, sendDisabled }));
    const add = tree.find(n => n.props.accessibilityLabel === '添加附件');
    const input = tree.find(n => n.props.placeholder === '给 MiBo 发送消息...');
    assert(add && input);
    assert.equal(add.props.disabled, sendDisabled);
    const siblings = tree.find(n => Array.isArray(n.props.children) && n.props.children.includes(input)).props.children;
    assert.equal(siblings[siblings.indexOf(input) - 1], add);
    return add.props;
  };
  assert.equal(row(true).accessibilityState.expanded, false);
  row(false).onPress();
  assert.equal(row(false).accessibilityState.expanded, true);
  row(true);
  assert.equal(row(false).accessibilityState.expanded, false);
});
