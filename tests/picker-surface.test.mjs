import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=p=>readFileSync(new URL('../src/'+p,import.meta.url),'utf8');
test('model and thinking expand the composer itself; voice settings keep the frosted picker',()=>{
 const composer=read('components/Composer.tsx');
 assert.match(composer,/modelMenuOpen && <View style=\{styles.modelMenu\}/);
 assert.equal((composer.match(/<Glass variant="liquid"/g) ?? []).length, 1);
 assert.doesNotMatch(composer,/<PickerSurface/);
 assert.doesNotMatch(composer,/>\{activeModelName\}</);
 assert.match(composer,/control === 'permission' && <View/);
 assert.doesNotMatch(composer,/control === 'thinking'/);
 assert.match(composer,/onPress=\{\(\) => setThinkingModel\(item.id\)\}/);
 assert.match(composer,/selectModel\(expandedModel.id, level\)/);
 assert.match(composer,/modelMenu: \{ alignSelf: 'stretch'/);
 const voice=read('screens/MiBoLocalVoiceSettings.tsx');
 assert.match(voice,/<PickerSurface radius=\{24\}/);
 assert.match(voice,/Math.max\(10,insets.bottom\)/);
 assert.match(voice,/ScrollView style=\{styles.list\}/);
});
test('picker has explicit theme tint, target-aware Android blur and nearly opaque fallback',()=>{
 const surface=read('components/PickerSurface.tsx');
 assert.match(surface,/canBlur \? 0.88 : 0.98/);
 assert.match(surface,/Number\(Platform.Version\) >= 31 && !!blurTarget/);
 assert.match(surface,/effectiveMode === 'dark'/);
 assert.match(surface,/pointerEvents/); // background must not intercept list touches
 assert.match(read('screens/SettingsScreen.tsx'),/PickerBlurTarget.Provider value=\{blurTarget\}/);
});

test('project composer follows desktop groups: attachments and permission left, context and model on the right', () => {
 const s = read('components/Composer.tsx');
 const toolbar = s.slice(s.indexOf('<View style={styles.composerToolbar}>'), s.indexOf('{!!voiceNotice'));
 const order = ['添加附件', '选择权限', 'styles.toolbarSpacer', 'accessibilityLabel={contextTipText}', '模型和思考等级', '语音输入', 'showStop ? \'停止\' : \'发送\''];
 let offset = -1;
 for (const entry of order) {
  const next = toolbar.indexOf(entry);
  assert.ok(next > offset, entry);
  offset = next;
 }
});
