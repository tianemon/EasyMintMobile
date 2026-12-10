import { uiCopy } from '../components/ui-copy';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Typography';
import { MAX_MIBO_TODO_TEXT, readTodos, todoTextChange, toggleTodo, writeTodo } from '../mibo/todos';
import type { MiBoTodo, MiBoTodoChange, MiBoTodoRpc } from '../mibo/todos';
import type { MiBoPhase } from '../mibo/useMiBo';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { chatInset, fontSize, radius, space } from '../theme/tokens';
import type { ThemeColors } from '../theme/tokens';

export function MiBoTodos({rpc, phase, supported, revision}: {
  rpc: MiBoTodoRpc; phase: MiBoPhase; supported?: boolean; revision: number;
}) {
  const {colors}=useTheme();
  const styles=useThemedStyles(makeStyles);
  const [rows,setRows]=useState<MiBoTodo[]>();
  const [completed,setCompleted]=useState(false);
  const [editing,setEditing]=useState<MiBoTodo>();
  const [draft,setDraft]=useState('');
  const [saving,setSaving]=useState(false);
  const [loadError,setLoadError]=useState('');
  const [saveError,setSaveError]=useState('');
  const list=useRef<ScrollView>(null);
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
      if(fromEditor){setDraft('');setEditing(undefined);if(change.action==='create')setCompleted(false);}
    }catch(reason){
      if(mounted.current)setSaveError(reason instanceof Error?reason.message:'待办未确认保存');
    }finally{
      pending.current=false;
      if(mounted.current){setSaving(false);void refresh();}
    }
  }

  const input=todoTextChange(draft,editing);
  const visible=rows?.filter(row=>row.completed===completed)??[];
  const notice=phase==='connecting'?'正在连接 MiBo…'
    : phase!=='connected'&&phase!=='needs-model'?'主机未连接，待办暂不可更改'
    : supported===false?'当前 MiBo 主机版本不支持待办'
    : supported===undefined?'正在读取主机能力…':'';
  return <ScrollView ref={list} style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
    <View style={styles.tabs} accessibilityRole="tablist">
      {[false,true].map(done=><Pressable key={String(done)} accessibilityRole="tab" accessibilityState={{selected:completed===done}}
        style={({pressed})=>[styles.tab,pressed&&styles.tabPressed]} onPress={()=>setCompleted(done)}>
        <Text style={[styles.tabLabel,completed===done&&styles.tabLabelActive]}>{done?'已完成':'待办中'}</Text>
        <View style={[styles.tabIndicator,completed===done&&styles.tabIndicatorActive]} />
      </Pressable>)}
    </View>
    {!!notice&&<Text accessibilityLiveRegion="polite" style={styles.muted}>{notice}</Text>}
    {!!loadError&&<Pressable accessibilityRole="button" style={styles.action} onPress={()=>void refresh()} disabled={!ready||saving}>
      <Text style={styles.error}>{uiCopy(loadError)} · 点此重试</Text>
    </Pressable>}
    {ready&&!rows&&!loadError&&<ActivityIndicator color={colors.accent} accessibilityLabel="正在读取待办" />}
    {ready&&rows&&<View style={styles.editor}>
      <TextInput ref={editor} accessibilityLabel={editing?'编辑待办':'新待办'} placeholder={editing?'编辑待办':'添加一条待办'}
        placeholderTextColor={colors.textMuted} value={draft} onChangeText={setDraft}
        editable={!saving} maxLength={MAX_MIBO_TODO_TEXT} multiline style={styles.input} />
      <View style={styles.editorActions}>
        {editing&&<Pressable accessibilityRole="button" style={styles.action} disabled={saving}
          onPress={()=>{setDraft('');setEditing(undefined);setSaveError('');}}><Text style={styles.muted}>取消</Text></Pressable>}
        <Pressable accessibilityRole="button" accessibilityState={{disabled:saving||!input}}
          disabled={saving||!input} style={[styles.action,styles.saveAction,(saving||!input)&&styles.disabled]}
          onPress={()=>{if(input)void save(input,true);}}>
          <Text style={styles.label}>{saving?'保存中…':editing?'保存':'添加'}</Text>
        </Pressable>
      </View>
    </View>}
    {!!saveError&&<Text accessibilityLiveRegion="polite" style={styles.error}>{uiCopy(saveError)}</Text>}
    {rows&&!visible.length&&<Text style={styles.empty}>{completed?'还没有已完成的待办':'没有未完成的待办'}</Text>}
    {visible.map(todo=><View key={todo.id} style={styles.row}>
      <Pressable accessibilityRole="checkbox" accessibilityLabel={todo.text}
        accessibilityState={{checked:todo.completed,disabled:!ready||saving}}
        disabled={!ready||saving} onPress={()=>void save(toggleTodo(todo))} style={styles.check}>
        <View style={[styles.box,todo.completed&&styles.checked]}>{todo.completed&&<Text style={styles.checkmark}>✓</Text>}</View>
      </Pressable>
      <Text style={[styles.todoText,todo.completed&&styles.completed]}>{todo.text}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={'编辑：'+todo.text}
        disabled={!ready||saving} style={styles.action} onPress={()=>{setEditing(todo);setDraft(todo.text);setSaveError('');list.current?.scrollTo({y:0});editor.current?.focus();}}>
        <Text style={styles.muted}>编辑</Text>
      </Pressable>
    </View>)}
  </ScrollView>;
}

const makeStyles=(colors:ThemeColors)=>StyleSheet.create({
  scroll:{flex:1},
  body:{paddingHorizontal:chatInset,paddingVertical:space.s4,gap:space.s2},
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
  checkmark:{color:colors.textInverse,fontSize:fontSize.xs,fontWeight:'700'},
  todoText:{flex:1,minWidth:0,paddingVertical:space.s2,color:colors.textPrimary,fontSize:fontSize.base},
  completed:{color:colors.textMuted,textDecorationLine:'line-through'},
  empty:{color:colors.textMuted,fontSize:fontSize.sm,textAlign:'center',padding:space.s4},
});
