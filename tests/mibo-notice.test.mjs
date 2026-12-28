import assert from 'node:assert/strict';
import test from 'node:test';
import { component,nodes } from './composer-fixture.mjs';

test('the shared notice floats below the header and dismiss does not retry or reveal a tunnel URL',()=>{
  let retries=0,closed=0;
  const render=component('components/MiBoNotice','MiBoNotice',{overrides:{
    '../theme/tokens':{fontSize:{sm:14},space:{s2:8,s3:12}},
    './ui-copy':{uiCopy:text=>text},'./Typography':{Text:'text'},
    'lucide-react-native':{CircleAlert:'warning',X:'close'}
  }});
  const props={top:62,text:'unexpected end of stream on https://127.0.0.1:44473/...',action:{label:'重试',onPress:()=>retries++},onDismiss:()=>closed++};
  const notice=render(props);
  assert.equal(notice.props.pointerEvents,'box-none');
  assert.equal(notice.props.style[0].position,'absolute');
  assert.equal(notice.props.style[1].top,70);
  const rows=nodes(notice);
  assert.equal(rows.find(x=>x.props.accessibilityLiveRegion).props.children,'连接中断，请稍后重试');
  rows.find(x=>x.props.accessibilityLabel==='关闭提示').props.onPress();
  assert.equal(closed,1);
  assert.equal(retries,0);
  assert.equal(render(props),null);
});
