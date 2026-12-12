import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
const app=readFileSync(new URL('../App.tsx',import.meta.url),'utf8');
const composer=readFileSync(new URL('../src/components/Composer.tsx',import.meta.url),'utf8');
test('project prompt optimization only uses the paired capable desktop and can be cancelled',()=>{
  assert.match(app,/!models\?\.features\?\.promptOptimization/);
  assert.match(app,/client\.command\('prompt\.optimize\.cancel', \{ \.\.\.scope, data: \{ requestId \}/);
  assert.match(app,/\{ requestId, prompt, model: selectedModel, thinkingLevel: thinking \}/);
});
test('optimization only replaces an unchanged draft in its original scope',()=>{
  assert.match(composer,/current\.draft === draft[\s\S]*current\.dictationOwner === props\.dictationOwner[\s\S]*current\.onDraftChange\(text\)/);
  assert.match(composer,/pendingPrompt\.current\?\.abort\(\)/);
  assert.match(composer,/提示词优化失败，原文已保留/);
});
