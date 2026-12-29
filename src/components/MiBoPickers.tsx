import { useContext, useEffect, useState, type ReactNode } from 'react';
import { AccessibilityInfo, Image, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Check, ChevronRight, ImagePlus, Play, X } from 'lucide-react-native';
import { File, Paths } from 'expo-file-system';
import * as ImagePicker from 'expo-image-picker';
import { randomUUID } from 'expo-crypto';
import { characters, characterNames, type Character, type Variant, type AvatarPrefs } from '../mibo/portrait';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import type { ThemeColors } from '../theme/tokens';
import { PhoneAvatar, PortraitImage } from './MiBoPortrait';
import { canRenderPet, MiBoActor } from './MiBoActor';
import { NeutralSwitch } from './NeutralSwitch';
import { Text } from './Typography';
import { Button } from './Button';

const variants = {color:'彩色 2D',svg:'黑白 2D'} as const;
const formats:Variant[]=['color','svg'];
const stills={
  maid:require('../../assets/mibo/mibo-idle.png'), energy:require('../../assets/mibo/energy-idle.png'),
  overtime:require('../../assets/mibo/overtime-idle.png'), builder:require('../../assets/mibo/builder-idle.png'),
  teacher:require('../../assets/mibo/teacher-idle.png'), catgirl:require('../../assets/mibo/catgirl-idle.png'),
};

function Sheet({title,busy,close,children}:{title:string;busy:boolean;close:()=>void;children:ReactNode}){
  const s=useThemedStyles(styles), {colors}=useTheme(), insets=useSafeAreaInsets();
  const dismiss=()=>{if(!busy)close()};
  return <Modal transparent visible animationType="fade" onRequestClose={dismiss} statusBarTranslucent>
    <View style={[s.backdrop,{paddingTop:insets.top+12}]}>
      <Pressable accessible={false} onPress={dismiss} style={StyleSheet.absoluteFill}/>
      <View style={[s.sheet,{paddingBottom:Math.max(18,insets.bottom+8)}]}>
        <View style={s.header}>
          <Text accessibilityRole="header" style={s.title}>{title}</Text>
          <Pressable accessibilityLabel="关闭" accessibilityRole="button" hitSlop={8} disabled={busy}
            style={({pressed})=>[s.close,pressed&&s.dim]} onPress={dismiss}><X size={19} color={colors.textSecondary}/></Pressable>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.content}>{children}</ScrollView>
      </View>
    </View>
  </Modal>;
}

function Choices({variant,selected,pick,busy,active}:{variant:Variant;selected?:Character;pick:(id:Character)=>void;busy:boolean;active?:Character}){
  const s=useThemedStyles(styles), {colors}=useTheme();
  return <View style={s.grid}>{characters.map(id=>{
    const chosen=selected===id;
    return <View key={id} style={s.cell}>
      <Pressable accessibilityRole="button" accessibilityState={{selected:chosen,disabled:busy}}
        accessibilityLabel={characterNames[id]+' · '+variants[variant]+(active===id?' · 使用中':'')}
        style={({pressed})=>[s.option,chosen&&s.selected,pressed&&s.dim]} disabled={busy} onPress={()=>pick(id)}>
        <PortraitImage id={id} variant={variant} size={46}/>
        <Text style={s.name}>{characterNames[id]}{active===id?' · 使用中':''}</Text>
        {chosen&&<Check style={s.check} size={15} color={colors.textPrimary}/>}
      </Pressable>
    </View>;
  })}</View>;
}

export function AvatarPicker(){
  const state=useContext(PhoneAvatar)!;
  const s=useThemedStyles(styles),{colors}=useTheme();
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  const {prefs}=state;
  async function choose(change?:Partial<AvatarPrefs>){
    if(busy)return;
    setBusy(true);setError('');
    let pending:File|undefined;
    try{
      if(!change){
        const result=await ImagePicker.launchImageLibraryAsync({mediaTypes:['images'],allowsEditing:true,aspect:[1,1],quality:.85});
        if(result.canceled)return;
        pending=new File(Paths.document,'mibo-avatar-'+randomUUID()+'.jpg');
        new File(result.assets[0].uri).copy(pending);
        change={custom:pending.name,useCustom:true};
      }
      await state.save({...prefs,...change});
      pending=undefined;
      state.close();
      if(change.custom&&prefs.custom)try{new File(Paths.document,prefs.custom).delete()}catch{/* Already removed. */}
    }catch{
      setError('头像未保存，请重新选择。');
      try{if(pending?.exists)pending.delete()}catch{/* Preserve the original error. */}
    }finally{setBusy(false)}
  }
  return <Sheet title="更换头像" close={state.close} busy={busy}>
    {formats.map(variant=><View key={variant}>
      <Text style={s.caption}>{variants[variant]}</Text>
      <Choices variant={variant} busy={busy} selected={!prefs.useCustom&&prefs.variant===variant?prefs.id:undefined}
        pick={id=>void choose({id,variant,useCustom:false})}/>
    </View>)}
    {prefs.custom&&<Pressable accessibilityRole="button" disabled={busy} onPress={()=>void choose({useCustom:true})}
      style={[s.row,s.optionRow,prefs.useCustom&&s.selected]}>
      <PortraitImage {...prefs} size={34}/><Text style={s.label}>自定义头像</Text>
      {prefs.useCustom&&<Check size={17} color={colors.textPrimary}/>}
    </Pressable>}
    {!!error&&<Text accessibilityRole="alert" style={s.error}>{error}</Text>}
    <Button tone="mist" label="上传头像" disabled={busy} onPress={()=>void choose()}
      leading={<ImagePlus size={18} color={colors.settingsActionText}/>}/>
  </Sheet>;
}

function Audition({id}:{id:Character}){
  const s=useThemedStyles(styles);
  const [ready,show]=useState(false),[failed,fail]=useState(false);
  const [cue,play]=useState<'wave'|'still'|'wipe'|'idle'>('still');
  const [expanded,expand]=useState(false);
  useEffect(()=>{
    let alive=true;
    void AccessibilityInfo.isReduceMotionEnabled().then(reduced=>{if(alive&&!reduced)play('wave')}).catch(()=>{});
    return ()=>{alive=false};
  },[]);
  useEffect(()=>{
    if(!ready || cue==='still')return;
    const timer=setTimeout(()=>play('still'),cue==='wipe'?2000:1300);
    return ()=>clearTimeout(timer);
  },[ready,cue]);
  const {colors}=useTheme();
  return <>
    <View style={s.preview}>
    {canRenderPet&&!failed&&<MiBoActor character={id} cue={cue} onPlaying={()=>show(true)} onUnavailable={()=>fail(true)}/>}
    {(!ready||failed)&&<Image source={stills[id]} style={s.still} resizeMode="contain" fadeDuration={0}/>}
    </View>
    {ready&&!failed&&<>
      <Pressable accessibilityRole="button" accessibilityState={{expanded}} onPress={()=>expand(!expanded)} style={s.audition}>
        <Play size={14} color={colors.textSecondary}/><Text style={s.note}>动作试演</Text>
      </Pressable>
      {expanded&&<View style={s.segment}>
        {([['wave','挥手'],['idle','点头'],['wipe','擦玻璃']] as const).map(([action,label])=>
          <Pressable accessibilityRole="button" key={action} onPress={()=>play(action)} style={[s.segmentItem,s.optionRow,action===cue&&s.selected]}>
            <Text style={s.name}>{label}</Text>
          </Pressable>)}
      </View>}
    </>}
  </>;
}

export function CharacterSettings({active,apply}:{active:Character;apply?:(id:Character)=>Promise<void>}){
  const state=useContext(PhoneAvatar)!;
  const s=useThemedStyles(styles),{colors}=useTheme();
  const [picked,pick]=useState<Character>(),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const {prefs,following,motion}=state;
  async function update(action:()=>Promise<void>,message:string){
    if(busy)return;
    setBusy(true);setError('');
    try{await action()}catch{setError(message)}finally{setBusy(false)}
  }
  const follow=(change:Partial<AvatarPrefs>)=>void update(()=>state.save({...prefs,...change}),'本机偏好未保存，请重试。');
  const warning=error?<Text style={s.error} accessibilityRole="alert">{error}</Text>:null;
  return <>
    {!following&&<Pressable accessibilityRole="button" disabled={!state.open} onPress={state.open} style={({pressed})=>[s.row,pressed&&s.dim]}>
      <Text style={s.label}>更换头像</Text><Text style={s.note}>{prefs.useCustom?'自定义头像':characterNames[prefs.id]+' · '+variants[prefs.variant]}</Text>
      <ChevronRight size={17} color={colors.textSecondary}/>
    </Pressable>}
    {state.failed&&<Text style={s.error}>未能读取本机头像偏好</Text>}
    {motion&&<>
      <Pressable accessibilityRole="button" disabled={!apply||busy} onPress={()=>{setError('');pick(active)}} style={({pressed})=>[s.row,pressed&&s.dim]}>
        <Text style={s.label}>更换形象</Text><Text style={s.note}>{characterNames[active]}</Text>
        {!!apply&&<ChevronRight size={17} color={colors.textSecondary}/>}
      </Pressable>
      <View style={s.row}><Text style={s.label}>头像跟随形象</Text>
        <NeutralSwitch accessibilityLabel="头像跟随形象" value={following} disabled={busy||!state.ready} onValueChange={followValue=>follow({follow:followValue})}/>
      </View>
      {following&&<View style={s.segment}>{formats.map(variant=><Pressable key={variant} accessibilityRole="button"
        accessibilityState={{selected:prefs.followVariant===variant}} disabled={busy} onPress={()=>follow({followVariant:variant})}
        style={[s.segmentItem,prefs.followVariant===variant&&s.selected]}>
        <PortraitImage variant={variant} id={active} size={30}/><Text style={s.name}>{variants[variant]}</Text>
      </Pressable>)}</View>}
    </>}
    {!picked&&warning}
    {picked&&<Sheet title="更换形象" close={()=>{pick(undefined);setError('')}} busy={busy}>
      <Audition key={picked} id={picked}/>
      <Choices selected={picked} active={active} variant="color" busy={busy} pick={id=>{pick(id);setError('')}}/>
      <Text style={s.note}>形象与 MiBo 主机同步</Text>
      {warning}
      <Button tone="mist" label={picked===active?'使用中':busy?'保存中…':'使用此形象'} disabled={!apply||busy||picked===active}
        onPress={()=>apply&&void update(async()=>{await apply(picked);pick(undefined)},'主机未确认形象，请检查连接后重试。')}/>
    </Sheet>}
  </>;
}

const styles=(c:ThemeColors)=>StyleSheet.create({
  backdrop:{flex:1,backgroundColor:c.overlay,justifyContent:'flex-end',alignItems:'center'},
  sheet:{width:'100%',maxWidth:520,maxHeight:'100%',backgroundColor:c.card,borderTopLeftRadius:26,borderTopRightRadius:26,paddingHorizontal:16},
  header:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingVertical:14,paddingHorizontal:4},
  close:{backgroundColor:c.surface,width:34,height:34,alignItems:'center',justifyContent:'center',borderRadius:17},
  title:{color:c.textPrimary,fontSize:19,fontWeight:'600'},content:{gap:14},
  grid:{flexDirection:'row',flexWrap:'wrap',marginHorizontal:-4},cell:{width:'33.333%',padding:4},
  option:{backgroundColor:c.surface,borderRadius:16,padding:9,gap:4,alignItems:'center'},
  name:{fontSize:13,color:c.textPrimary,textAlign:'center'},check:{position:'absolute',right:7,top:7},
  caption:{fontSize:14,color:c.textSecondary,marginBottom:5},note:{fontSize:13,color:c.textSecondary,textAlign:'center'},
  row:{minHeight:52,flexDirection:'row',alignItems:'center',paddingHorizontal:16,gap:8},
  optionRow:{backgroundColor:c.surface,borderRadius:14},label:{color:c.textPrimary,fontSize:15,flex:1},
  dim:{opacity:.62},selected:{backgroundColor:c.selectedRowBg},
  segment:{flexDirection:'row',gap:6,marginHorizontal:16,marginBottom:12},
  segmentItem:{flex:1,flexDirection:'row',alignItems:'center',justifyContent:'center',gap:5,borderRadius:14,paddingVertical:6},
  audition:{alignSelf:"center",flexDirection:"row",alignItems:"center",gap:5,minHeight:40},
  preview:{width:178,aspectRatio:240/260,alignSelf:'center'},still:{width:'100%',height:'100%'},
  error:{fontSize:13,color:c.fail,paddingHorizontal:16,paddingVertical:6},
});
