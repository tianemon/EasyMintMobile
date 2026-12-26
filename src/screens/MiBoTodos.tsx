import type {PaperClient} from '../mibo/paper/client';
import {tasks} from '../mibo/paper/model';
import { uiCopy } from '../components/ui-copy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, LayoutAnimation, Pressable, ScrollView, type ScrollViewInstance, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Typography';
import { useReduceMotion } from '../components/useReduceMotion';
import { CheckIcon } from '../components/icons';
import { readTodos, todoTextChange, toggleTodo, writeTodo } from '../mibo/todos';
import type { MiBoTodo, MiBoTodoChange, MiBoTodoRpc } from '../mibo/todos';
import type { MiBoPhase } from '../mibo/useMiBo';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { chatInset, fontSize, radius, space } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';

export function MiBoTodos({rpc, phase, supported, revision,papers,openNote}: {
  papers?:PaperClient;openNote?:(id:string,item:string)=>void;
  rpc: MiBoTodoRpc; phase: MiBoPhase; supported?: boolean; revision: number;
}) {
  const {colors}=useTheme();
  const styles=useThemedStyles(makeStyles);
  const [notes,setNotes]=useState(papers?.view().items??[]);
  const [rows,setRows]=useState<MiBoTodo[]>();
  const [completed,setCompleted]=useState(false);
  const [editorMode,setEditorMode]=useState<'create'|MiBoTodo>();
  const editing=editorMode==='create'?undefined:editorMode;
  const [draft,setDraft]=useState('');
  const [saving,setSaving]=useState(false);
  const [loadError,setLoadError]=useState('');
  const [saveError,setSaveError]=useState('');
  const reduceMotion=useReduceMotion();
  const list=useRef<ScrollViewInstance>(null);
  const editor=useRef<TextInput>(null);
  const sequence=useRef(0);
  const mounted=useRef(false);
  const pending=useRef(false);
  const ready=(phase==='connected'||phase==='needs-model') && supported===true;
  const currentReady=useRef(ready);
  currentReady.current=ready;
  useEffect(()=>{
    mounted.current=true;
    return ()=>{mounted.current=false;sequence.current++;};
  },[]);
  const animateEditor=()=>{
    if(!reduceMotion)LayoutAnimation.configureNext({
      duration:190, create:{type:'easeOut',property:'opacity'}, update:{type:'easeInEaseOut'},
      delete:{type:'easeIn',property:'opacity'},
    });
  };
  function openEditor(todo?:MiBoTodo) {
    if(!ready||pending.current||!rows)return;
    if(!editorMode)animateEditor();
    setDraft(todo?.text??'');
    setEditorMode(todo??'create');
    setSaveError('');
    list.current?.scrollTo({y:0,animated:!reduceMotion});
    if(editorMode)editor.current?.focus();
  }
  function closeEditor() {
    Keyboard.dismiss();
    animateEditor();
    setDraft('');
    setEditorMode(undefined);
    setSaveError('');
  }

  const refresh=useCallback(async()=>{
    if(!currentReady.current || pending.current)return;
    const request=++sequence.current;
    try{
      const snapshot=await readTodos(rpc);
      if(mounted.current&&currentReady.current&&request===sequence.current){
        setRows(snapshot);
        setLoadError('');
      }
    }catch(reason){
      if(mounted.current&&currentReady.current&&request===sequence.current)
        setLoadError(reason instanceof Error?reason.message:'读取待办失败');
    }
  },[rpc]);
  useEffect(()=>{if(ready)void refresh();else sequence.current++;},[ready, refresh, revision]);

  useEffect(()=>{
    if(!papers){setNotes([]);return;}
    setNotes(papers.view().items);
    return papers.subscribe(()=>setNotes(papers.view().items));
  },[papers]);
  async function save(change:MiBoTodoChange, fromEditor=false) {
    if(pending.current || !currentReady.current || !rows)return;
    pending.current=true;
    sequence.current++; // A read started before this write cannot replace its receipt.
    setSaving(true);
    setSaveError('');
    try{
      const item=await writeTodo(rpc,change);
      if(!mounted.current)return;
      setRows(previous=>[item,...(previous??[]).filter(row=>row.id!==item.id)]
        .sort((a,b)=>Number(a.completed)-Number(b.completed)||b.createdAt-a.createdAt));
      if(fromEditor){closeEditor();if(change.action==='create')setCompleted(false);}
    }catch(reason){
      if(mounted.current)setSaveError(reason instanceof Error?reason.message:'待办未确认保存');
    }finally{
      pending.current=false;
      if(mounted.current){setSaving(false);void refresh();}
    }
  }

  const input=editorMode?todoTextChange(draft,editing):null;
  const newDisabled=!ready||!rows||saving||!!editorMode;
  const visible=rows?.filter(row=>row.completed===completed)??[];
  const noteRows=notes.flatMap(item=>item.doc.kind==='note'&&!item.doc.trashed?
    tasks(item.doc.body).filter(t=>t.checked===completed).map(task=>({task,page:item.id,name:item.doc.title||'笔记'})):[]);
  const notice=phase==='connecting'?'正在连接 MiBo…'
    : phase!=='connected'&&phase!=='needs-model'?'主机未连接，独立待办暂不可更改'
    : supported===false?'当前 MiBo 主机版本不支持待办'
    : supported===undefined?'正在读取主机能力…':'';
  return <ScrollView ref={list} style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
    <View style={styles.topRow}>
      <View style={styles.tabs} accessibilityRole="tablist">
        {[false,true].map(done=><Pressable key={String(done)} accessibilityRole="tab" accessibilityState={{selected:completed===done}}
          style={({pressed})=>[styles.tab,pressed&&styles.tabPressed]} onPress={()=>setCompleted(done)}>
          <Text style={[styles.tabLabel,completed===done&&styles.tabLabelActive]}>{done?'已完成':'待办中'}</Text>
          <View style={[styles.tabIndicator,completed===done&&styles.tabIndicatorActive]} />
        </Pressable>)}
      </View>
      <Pressable accessibilityRole="button" accessibilityLabel="新建待办" accessibilityState={{disabled:newDisabled}}
        disabled={newDisabled} onPress={()=>openEditor()}
        style={({pressed})=>[styles.newTouch,(newDisabled||pressed)&&styles.disabled]}>
        <View style={styles.newPill} pointerEvents="none"><Text style={styles.label}>新建</Text></View>
      </Pressable>
    </View>
    {!!notice&&<Text accessibilityLiveRegion="polite" style={styles.muted}>{notice}</Text>}
    {!!loadError&&<Pressable accessibilityRole="button" style={styles.action} onPress={()=>void refresh()} disabled={!ready||saving}>
      <Text style={styles.error}>{uiCopy(loadError)} · 点此重试</Text>
    </Pressable>}
    {ready&&!rows&&!loadError&&<ActivityIndicator color={colors.accent} accessibilityLabel="正在读取待办" />}
    {rows&&editorMode&&<View style={styles.editor}>
      <TextInput ref={editor} autoFocus accessibilityLabel={editing?'编辑待办':'新待办'} placeholder={editing?'编辑待办':'添加一条待办'}
        placeholderTextColor={colors.textMuted} value={draft} onChangeText={setDraft}
        editable={ready&&!saving} multiline style={styles.input} />
      <View style={styles.editorActions}>
        <Pressable accessibilityRole="button" style={styles.action} disabled={saving}
          onPress={closeEditor}><Text style={styles.muted}>取消</Text></Pressable>
        <Pressable accessibilityRole="button" accessibilityState={{disabled:!ready||saving||!input}}
          disabled={!ready||saving||!input} style={[styles.action,styles.saveAction,(!ready||saving||!input)&&styles.disabled]}
          onPress={()=>{if(input)void save(input,true);}}>
          <Text style={styles.label}>{saving?'保存中…':editing?'保存':'添加'}</Text>
        </Pressable>
      </View>
    </View>}
    {!!saveError&&<Text accessibilityLiveRegion="polite" style={styles.error}>{uiCopy(saveError)}</Text>}
    {rows&&!visible.length&&!noteRows.length&&<Text style={styles.empty}>{completed?'还没有已完成的待办':'没有未完成的待办'}</Text>}
    {noteRows.map(({page,name,task})=><View key={page+'/'+task.id} style={styles.row}>
      <Pressable accessibilityRole="checkbox" accessibilityLabel={task.text} accessibilityState={{checked:task.checked}}
        style={styles.check} onPress={()=>void papers?.toggle(page,task.id,!task.checked).catch(e=>setSaveError(String(e)))}>
        <View style={[styles.box,task.checked&&styles.checked]}>{task.checked&&<CheckIcon size={13} color={colors.textInverse}/>}</View>
      </Pressable>
      <Pressable accessibilityRole="button" style={styles.note} onPress={()=>openNote?.(page,task.id)}>
        <Text style={[styles.label,task.checked&&styles.completed]}>{task.text}</Text>
        <Text style={styles.muted}>{name}</Text>
      </Pressable>
    </View>)}
    {visible.map(todo=><View key={todo.id} style={styles.row}>
      <Pressable accessibilityRole="checkbox" accessibilityLabel={todo.text}
        accessibilityState={{checked:todo.completed,disabled:!ready||saving}}
        disabled={!ready||saving} onPress={()=>void save(toggleTodo(todo))} style={styles.check}>
        <View style={[styles.box,todo.completed&&styles.checked]}>{todo.completed&&<CheckIcon size={13} color={colors.textInverse} />}</View>
      </Pressable>
      <Text style={[styles.todoText,todo.completed&&styles.completed]}>{todo.text}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={'编辑：'+todo.text}
        disabled={!ready||saving} style={styles.action} onPress={()=>openEditor(todo)}>
        <Text style={styles.muted}>编辑</Text>
      </Pressable>
    </View>)}
  </ScrollView>;
}

const makeStyles=(colors:ThemeColors)=>StyleSheet.create({
  scroll:{flex:1},
  note:{flex:1,minWidth:0,paddingVertical:space.s2},
  body:{paddingHorizontal:chatInset,paddingVertical:space.s4,gap:space.s2},
  topRow:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:space.s2},
  newTouch:{minHeight:44,minWidth:48,justifyContent:'center',alignItems:'stretch'},
  newPill:{minHeight:28,paddingVertical:space.s1,paddingHorizontal:12,justifyContent:'center',alignItems:'center',borderRadius:radius.lg,backgroundColor:colors.surfaceHover},
  tabs:{flexDirection:'row',gap:space.s2},
  tab:{minHeight:44,paddingHorizontal:12,justifyContent:'center',alignItems:'center'},
  tabPressed:{opacity:.55},
  tabLabel:{color:colors.textSecondary,fontSize:fontSize.sm,fontWeight:'600'},
  tabLabelActive:{color:colors.accent},
  tabIndicator:{position:'absolute',bottom:3,height:2,left:12,right:12,borderRadius:radius.full},
  tabIndicatorActive:{backgroundColor:colors.accent},
  action:{minHeight:38,paddingHorizontal:12,justifyContent:'center',alignItems:'center',borderRadius:radius.lg},
  saveAction:{backgroundColor:colors.surfaceHover},
  disabled:{opacity:.55},
  label:{color:colors.textPrimary,fontSize:fontSize.sm,fontWeight:'600'},
  muted:{color:colors.textSecondary,fontSize:fontSize.sm},
  error:{color:colors.danger,fontSize:fontSize.sm},
  editor:{backgroundColor:colors.card,borderColor:colors.border,borderWidth:StyleSheet.hairlineWidth,borderRadius:radius.lg,padding:space.s2,gap:space.s2},
  input:{minHeight:54,maxHeight:188,padding:space.s2,color:colors.textPrimary,fontSize:fontSize.base,textAlignVertical:'top'},
  editorActions:{flexDirection:'row',justifyContent:'flex-end',gap:space.s2},
  row:{minHeight:48,flexDirection:'row',alignItems:'center',backgroundColor:colors.card,borderRadius:radius.lg,paddingEnd:4},
  check:{width:44,minHeight:44,alignItems:'center',justifyContent:'center'},
  box:{width:18,height:18,borderWidth:1,borderColor:colors.textMuted,borderRadius:radius.full,alignItems:'center',justifyContent:'center'},
  checked:{backgroundColor:colors.accent,borderColor:colors.accent},
  todoText:{flex:1,minWidth:0,paddingVertical:space.s2,color:colors.textPrimary,fontSize:fontSize.base},
  completed:{color:colors.textMuted,textDecorationLine:'line-through'},
  empty:{color:colors.textMuted,fontSize:fontSize.sm,textAlign:'center',padding:space.s4},
});
