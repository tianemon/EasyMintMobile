import assert from 'node:assert/strict';
import test from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { component, nodes } from './composer-fixture.mjs';
import * as edit from '../src/mibo/settings-edit.ts';

test('folded memory and rules retain drafts, detect remote changes and cancel to latest', async () => {
  const render = component('screens/MiBoSettings','MiBoSettings',{overrides:{
    '../mibo/settings-edit':edit, '../components/SettingsDisclosure':{SettingsDisclosure:'disclosure'},
  }});
  const props={hosts:[],activeHostId:'paired',hostStatus:{instanceId:'paired',access:{manage:true}},
    revision:1,rpc:async method=>{
      if(method==='read-memory')return {content:'记忆'+props.revision,hash:String(props.revision)};
      if(method==='role-settings')return {rules:'规则'+props.revision,revision:String(props.revision)};
    }};
  function page(){
    const entry=render(props);
    return nodes(entry.type(entry.props));
  }
  let closed=0;
  function section(label){
    const disclosure=page().find(n=>n.type==='disclosure'&&n.props.label===label);
    const body=nodes(disclosure.props.children(()=>closed++));
    return {
      field:body.find(n=>n.props.accessibilityLabel===label).props,
      cancel:body.find(n=>n.props.label==='取消').props,
      save:body.find(n=>n.props.label==='保存').props,
    };
  }
  page();await setImmediate();
  for(const label of ['MiBo 记忆','工作规则']){
    const field=section(label).field;
    assert([field.style].flat().includes('roleInput'));
    field.onChangeText('临时'+label);
    assert.equal(section(label).save.disabled,false);
  }
  props.revision++;
  page();await setImmediate();
  for(const label of ['MiBo 记忆','工作规则']){
    assert.equal(section(label).field.value,'临时'+label);
    assert.equal(section(label).save.disabled,true);
    section(label).cancel.onPress();
    assert.equal(section(label).field.value,label.slice(-2)+'2');
  }
  assert.equal(closed,2);
});

test('one interrupted setting leaves other sections readable without displaying a stale chat error',async()=>{
  const render=component('screens/MiBoSettings','MiBoSettings',{overrides:{
    '../mibo/settings-edit':edit, '../components/SettingsDisclosure':{SettingsDisclosure:'disclosure'},
    '../components/MiBoNotice':{MiBoNotice:'notice'},
  }});
  let fail=true;
  const props={hosts:[],activeHostId:'paired',hostStatus:{instanceId:'paired',access:{manage:true}},
    connectionError:'unexpected end of stream on https://127.0.0.1:44473/...',revision:1,rpc:async method=>{
      if(method==='providers'&&fail)throw Error(props.connectionError);
      if(method==='read-memory')return {content:'保留的记忆',hash:'abc'};
    }};
  function page(){const entry=render(props);return nodes(entry.type(entry.props));}
  page();await setImmediate();
  const notice=page().find(n=>n.type==='notice');
  assert.equal(notice.props.text,'模型未能载入');
  assert(page().some(n=>n.props.label==='MiBo 记忆'));
  fail=false;notice.props.action.onPress();await setImmediate();
  assert(!page().some(n=>n.type==='notice'||n.props.children===props.connectionError));
});
