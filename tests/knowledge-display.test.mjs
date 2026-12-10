import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { knowledgeToolLabel, toolActivity, toolActivityIcon, toolDisplay, toolLabel, toolStatus, toolStatusTargeted } from '../src/session/tools.ts';

const display = (name, input = {}) => toolDisplay({ kind: 'tool', id: 'synthetic', name, input, state: 'done' });

test('现行知识工具按 action 显示中文动作，标题与状态消费同一含义', () => {
  assert.equal(toolLabel('memory'), '记忆');
  assert.equal(toolLabel('experience'), '经验');
  assert.equal(display('memory', { action: 'write_summary' }), '记忆 · 整理记忆摘要');
  assert.equal(display('experience', { action: 'search', query: '受控比较' }), '经验 · 搜索经验 · 受控比较');
  for (const action of ['save', 'search', 'read', 'update', 'forget', 'edit', 'archive', 'restore', 'cancel', 'read_summary', 'write_summary']) {
    assert.notEqual(knowledgeToolLabel('memory', { action }), '记忆', action);
  }
  for (const action of ['save', 'search', 'read', 'update', 'forget', 'archive', 'invalidate', 'restore']) {
    assert.notEqual(knowledgeToolLabel('experience', { action }), '经验', action);
  }
  assert.equal(toolStatusTargeted('memory', { action: 'read_summary' }), '正在查看记忆摘要');
  assert.equal(toolActivity('experience', { action: 'invalidate' }, 'done').text, '已标记经验失效');
  assert.equal(toolActivity('experience', { action: 'invalidate' }, 'failed').text, '标记经验失效失败');
  assert.equal(toolActivity('experience', { action: 'save' }, 'cancelled').text, '已取消保存经验');
  assert.equal(toolActivity('memory', { action: 'write_summary' }, 'unfinished').text, '未完成整理记忆摘要');
});

test('领域引导在工具标题和进度中保留专用含义', () => {
  assert.equal(toolLabel('offer_domain_guidance'), '建议领域引导');
  assert.equal(display('offer_domain_guidance'), '建议领域引导');
  assert.equal(toolStatus('offer_domain_guidance'), '建议领域引导');
  assert.equal(toolActivity('offer_domain_guidance', {}, 'failed').text, '建议领域引导失败');
  assert.equal(toolActivityIcon('offer_domain_guidance'), 'ask_user');
});

test('历史别名及原有技能详情保持可读', () => {
  assert.equal(display('learn', { skill: { name: 'pdf' } }), '沉淀经验 · 沉淀技能：pdf');
  assert.equal(display('learn'), '沉淀经验');
  assert.equal(toolLabel('search_experiences'), '搜索经验');
  assert.equal(toolLabel('retire_experiences'), '退役经验');
  assert.equal(toolActivity('learn', {}, 'done').text, '已保存经验');
  assert.equal(toolActivity('search_experiences', { query: 'old' }).text, '正在搜索经验 old');
});

test('新增名称与历史别名复用既有 SVG 图标，状态行也能找到图标', () => {
  const icons = readFileSync(new URL('../src/components/icons.tsx', import.meta.url), 'utf8');
  const start = icons.indexOf('function toolIconShape');
  const end = icons.indexOf('/** 工具标题图标', start);
  const names = new Set([...icons.slice(start, end).matchAll(/case '([^']+)'/g)].map(match => match[1]));
  for (const name of ['memory', 'experience', 'offer_domain_guidance', 'learn', 'search_experiences']) assert.ok(names.has(name), name);
  assert.equal(toolActivityIcon('memory'), 'memory');
  assert.equal(toolActivityIcon('experience'), 'experience');
  assert.equal(toolActivityIcon('learn'), 'experience');
  assert.equal(toolActivityIcon('search_experiences'), 'experience');
});
