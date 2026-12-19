import assert from 'node:assert/strict';
import test from 'node:test';
import { interactionHabits, interactionPreview, toggleHabit, editCharacter, maintenancePatch, maintenanceState } from '../src/mibo/interaction.ts';

const draft = { habits: [], privateName: 'For preview only', characters:{} };
test('private names are only included when explicitly revealed', () => {
  assert.equal(interactionPreview(draft,false).includes(draft.privateName),false);
  assert.equal(interactionPreview(draft,true),draft.privateName+'，我在听');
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
