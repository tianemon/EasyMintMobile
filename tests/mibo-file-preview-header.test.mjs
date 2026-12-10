import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';

// Exercise the actual modal header JSX with the same tiny RN element harness as the file cards.
const source = readFileSync(new URL('../src/screens/MiBoScreen.tsx', import.meta.url), 'utf8');
const from = source.indexOf('<View style={styles.previewHeader}>');
const to = source.indexOf('</View>', from);
assert.notEqual(from, -1);
const compiled = ts.transpileModule('(' + source.slice(from, to + '</View>'.length) + ')', {
  compilerOptions: {jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022},
}).outputText;
function render(preview) {
  const calls = [];
  const tree = vm.runInNewContext(compiled, {
    View:'View', Text:'Text', Pressable:'Pressable', Icon:'Icon', preview,
    styles:new Proxy({}, {get:(_, key) => String(key)}), darkColors:{textSecondary:'neutral'},
    openDelivery:(id, save) => calls.push([id,save]), setPreview:value => calls.push(['close',value]),
    React:{createElement:(type, props, ...children) => ({type, props, children})},
  });
  return {tree,calls};
}
test('header keeps long names on one line and separates save from neutral accessible close', () => {
  const name = '非常长的查验文件名'.repeat(30) + '.txt';
  const {tree,calls} = render({id:'receipt',name});
  const [title,save,close] = tree.children;
  assert.deepEqual([title.children[0],title.props.numberOfLines,title.props.ellipsizeMode],[name,1,'middle']);
  assert.equal(save.children[0].props.style,'previewSave');
  assert.deepEqual([close.children[0].props.name,close.children[0].props.color],['cross','neutral']);
  for (const [control,label] of [[save,'保存文件'],[close,'关闭文件预览']]) {
    assert.equal(control.props.accessibilityRole,'button');
    assert.equal(control.props.accessibilityLabel,label);
    assert.equal(control.props.style({pressed:false})[0],'previewAction');
    assert.equal(control.props.style({pressed:true})[1],'previewActionPressed');
    assert.equal(control.props.hitSlop.top+control.props.hitSlop.bottom,24);
  }
  assert.match(source,/previewAction: \{ minWidth: 44, minHeight: 20/);
  assert.deepEqual(calls,[]);
  save.props.onPress(); close.props.onPress();
  assert.deepEqual(calls,[['receipt',true],['close',undefined]]);
});
test('preview without a delivery id has only the close action', () => {
  const {tree,calls}=render({name:'图片'});
  assert.equal(tree.children[1],false);
  tree.children[2].props.onPress();
  assert.deepEqual(calls,[['close',undefined]]);
});
