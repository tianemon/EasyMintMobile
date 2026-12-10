import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const read=p=>readFileSync(new URL('../src/'+p,import.meta.url),'utf8');
test('only model and voice list surfaces opt into stronger frosted material',()=>{
 const composer=read('components/Composer.tsx');
 assert.match(composer,/control === 'model' && <PickerSurface target=\{props.blurTarget\}/);
 assert.match(composer,/control === 'permission' && <View/);
 assert.match(composer,/control === 'thinking' && <View/);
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
