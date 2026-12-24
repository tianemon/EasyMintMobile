import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { htmlPreviewDocument, allowPreviewNavigation } from '../src/mibo/html-preview.ts';

test('the attachment remains a self-contained sandboxed frame, including markup with attributes and entities',()=>{
  const original='<div title="数据">西湖 &amp; 钱塘江</div><script>console.log(1)</script>';
  const html=htmlPreviewDocument(original);
  assert.ok(html.includes('sandbox="allow-scripts"'));
  assert.ok(html.includes("default-src 'none'"));
  assert.ok(html.includes('&lt;div title=&quot;数据&quot;&gt;西湖 &amp;amp; 钱塘江'));
  assert.doesNotMatch(html,/allow-same-origin|allow-top-navigation|allow-popups|<script>/);
  assert.ok(allowPreviewNavigation({url:'about:blank'}));
  assert.ok(allowPreviewNavigation({url:'about:srcdoc#section'}));
  for(const url of ['file:///a','content://a','https://example.org','intent://example']) assert.equal(allowPreviewNavigation({url}),false);
});
test('MiBo preview opens the dedicated viewer only after the original file has been read and scope checked',()=>{
  const src=readFileSync(new URL('../src/screens/MiBoScreen.tsx',import.meta.url),'utf8');
  assert.match(src,/case 'html':[\s\S]*?await readDeliveryHtml\(uri\);\s*if \(stillHere\(\)\) setPreview\(\{name,id,html\}\)/);
  assert.match(src,/<MiBoHtmlPreview key=\{preview.id\} html=\{preview.html\}/);
  const viewer=readFileSync(new URL('../src/components/MiBoHtmlPreview.tsx',import.meta.url),'utf8');
  assert.doesNotMatch(viewer,/onMessage|injectJavaScript|MiBoPaper/);
  assert.match(viewer,/allowFileAccess=\{false\}/);
  assert.match(viewer,/onShouldStartLoadWithRequest=\{allowPreviewNavigation\}/);
});
