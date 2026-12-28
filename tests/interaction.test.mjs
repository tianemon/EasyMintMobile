import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { nodes } from './composer-fixture.mjs';
import { interactionHabits, toggleHabit, editCharacter, maintenancePatch, maintenanceState } from '../src/mibo/interaction.ts';

const draft = { habits: [], privateName: 'For preview only', characters:{} };
test('the address stays masked until explicitly revealed, and never triggers a reply or save', async () => {
  const source=readFileSync(new URL('../src/screens/MiBoSettings.tsx',import.meta.url),'utf8');
  const body=source.slice(source.indexOf('function InteractionPanel('),source.indexOf('const makeStyles'));
  const code=ts.transpileModule('export '+body,{compilerOptions:{
    jsx:ts.JsxEmit.ReactJSX,module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,
  }}).outputText;
  const jsx=(type,props)=>({type,props});
  const state=[],calls=[],exports={},effects=[];
  let at, background, timeout;
  vm.runInNewContext(code,{
    exports, require:()=>({jsx,jsxs:jsx}), useThemedStyles:()=>({}),useTheme:()=>({colors:{}}),
    useState(initial){const i=at++;if(!(i in state))state[i]=initial;return [state[i],v=>{state[i]=v;}];},
    useEffect(fn,deps){
      const i=at++;
      if(effects[i]&&deps.every((v,j)=>Object.is(v,effects[i][j])))return;
      effects[i]=deps;
      fn();
    },
    setTimeout(fn,ms){timeout={fn,ms};},AppState:{addEventListener(_,fn){background=fn;}},
    View:'view',Text:'text',TextInput:'input',Pressable:'press',Eye:'eye',EyeOff:'eyeOff',Switch:'switch',
    Button:'button',MiBoSettingLabel:'label',habitLabels:{},makeStyles:{},
  });
  const rpc=async(_,method)=>{
    calls.push(method);return {settings:draft,bases:{},unavailable:[],revision:'one'};
  };
  function render(style='maid'){
    at=0;
    return nodes(exports.InteractionPanel({style,rpc}));
  }
  render();await new Promise(resolve=>setImmediate(resolve));
  for (const style of ['maid','teacher','catgirl-nap']) {
    assert(render(style).some(n=>n.type==='text' && n.props.children==='个性人设'));
  }
  const field=()=>render().find(n=>n.type==='input'&&n.props.accessibilityLabel==='私下的称呼').props;
  const reveal=()=>render().find(n=>n.props.accessibilityLabel==='显示称呼').props.onPress();
  assert.equal(field().value,'');
  reveal();assert.equal(field().value,draft.privateName);
  assert(!render().some(n=>n.type==='text'&&String(n.props.children).includes(draft.privateName)));
  assert.equal(timeout.ms,7000);timeout.fn();assert.equal(field().value,'');
  reveal();render();background('background');assert.equal(field().value,'');
  field().onFocus();assert.equal(field().secureTextEntry,undefined);assert.equal(field().value,draft.privateName);
  field().onBlur();assert.equal(field().value,'');
  assert.deepEqual(calls,['persona-settings']);
});
test('edits do not mutate saved habits and can be revoked individually', () => {
  let edited = draft;
  for (const habit of interactionHabits) edited = toggleHabit(edited, habit);
  assert.deepEqual(edited.habits, interactionHabits);
  assert.deepEqual(draft.habits, []);
  for (const habit of interactionHabits) edited = toggleHabit(edited, habit);
  assert.deepEqual(edited, draft);
});
test('mobile edits retain the host profiles, inactive draft, detailed fields and private notes',()=>{
  const teacher={mode:'detailed',enabled:true,growing:false,description:'inactive',traits:['warm'],notes:{speech:'brief'},growthNotes:'private'};
  const original={...draft,characters:{teacher,maid:{...teacher,mode:'simple'}}};
  const enabled=editCharacter(original,'teacher',{growing:true});
  assert.deepEqual(enabled.characters.teacher,{...teacher,growing:true,baseOnly:undefined});
  assert.equal(teacher.growing,false);
  const edited=editCharacter(enabled,'maid',{description:'new'});
  assert.deepEqual(edited.characters.maid,{...original.characters.maid,description:'new',baseOnly:false});
  assert.equal(edited.characters.teacher,enabled.characters.teacher);
  assert.equal(editCharacter(draft,'maid',{growing:true}).characters.maid.baseOnly,true);
});
test('background personalization writes only the host maintenance switch and checks its receipt',()=>{
  assert.deepEqual(maintenancePatch(),{});
  assert.deepEqual(maintenancePatch(false),{capabilities:{'memory-maintenance':false}});
  const state={capabilities:[{id:'memory',enabled:false},{id:'memory-maintenance',configured:true,enabled:false}]};
  assert.deepEqual(maintenanceState(state,true),{configured:true,memoryEnabled:false});
  assert.throws(()=>maintenanceState(state,false));
  assert.throws(()=>maintenanceState({}));
});
