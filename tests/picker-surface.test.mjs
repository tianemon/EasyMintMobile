import test from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';
import { component, composer, nodes } from './composer-fixture.mjs';

test('model and thinking share the composer; selecting a level commits once', async () => {
  const picks = [], render = composer();
  const props = {
    provider: { currentModel: 'a', models: [
      { id: 'a', name: 'One', thinkingLevels: ['low'] },
      { id: 'b', name: 'Two', thinkingLevels: ['low', 'high'] },
    ] },
    onSelectModel: async (...args) => picks.push(args),
    onControlChange: next => { props.control = next; },
  };
  const button = label => render(props).find(n => n.props.accessibilityLabel?.startsWith(label));
  const first = render(props);
  const labels = first.filter(n => n.type === 'Pressable').map(n => n.props.accessibilityLabel);
  assert.deepEqual(labels.map(label => label.split('，')[0]), [
    '添加附件', '选择权限', '上下文用量暂未上报', '模型和思考等级', '语音输入', '发送',
  ]);
  button('模型和思考等级').props.onPress();
  assert.equal(props.control, 'model');
  const menu = render(props);
  assert.equal(menu.filter(n => n.type === 'Glass' && n.props.variant === 'liquid').length, 1);
  assert.equal(menu.some(n => n.type === 'Modal' || n.type === 'PickerSurface'), false);
  button('Two的思考等级').props.onPress();
  const level = render(props).find(n => n.type === 'Pressable' && n.key === 'high');
  level.props.onPress();
  level.props.onPress();
  await setImmediate();
  assert.deepEqual(picks, [['b', 'high']]);
  assert.equal(props.control, null);
  button('选择权限').props.onPress();
  assert.equal(props.control, 'permission');
  assert.equal(button('返回模型列表'), undefined);
});

test('voice picker remains scrollable and clears the safe area', async () => {
  for (const bottom of [0, 32]) {
    const render = component('screens/MiBoLocalVoiceSettings', 'MiBoLocalVoiceSettings', { insets: bottom });
    render();
    await setImmediate();
    const voice = nodes(render()).find(n => n.props.accessibilityLabel === '音色，—');
    assert.equal(voice.props.disabled, false);
    voice.props.onPress();
    const sheet = nodes(render()).find(n => n.type === 'PickerSurface');
    assert.equal(sheet.props.radius, 24);
    assert.equal(sheet.props.style.at(-1).marginBottom, bottom || 10);
    assert.ok(nodes(sheet).some(n => n.type === 'ScrollView'));
  }
});

test('picker tint follows the theme; blur needs a supported target and never consumes touches', () => {
  const target = { current: {} };
  for (const [os, version, inherited, blur] of [
    ['android', 30, target, false], ['android', 31, undefined, false],
    ['android', 31, target, true], ['ios', 18, undefined, true],
  ]) {
    for (const mode of ['light', 'dark']) {
      const surface = component('components/PickerSurface', 'PickerSurface', { os, version, target: inherited, mode });
      const [background, content] = surface({ children: 'rows' }).props.children;
      assert.equal(content.props.children, 'rows');
      assert.equal(background.props.pointerEvents, 'none');
      const material = background.props.children.props;
      assert.equal(material.blur, blur);
      assert.equal(material.blurTarget, inherited);
      const tint = mode === 'dark' ? '31,33,37' : '250,251,252';
      assert.equal(material.fill, 'rgba(' + tint + ',' + (blur ? 0.88 : 0.98) + ')');
    }
  }
});
