import { getStringAsync } from 'expo-clipboard';
import { CredentialInput } from '../components/CredentialInput';
import { uiCopy } from '../components/ui-copy';
import { SettingsDisclosure } from '../components/SettingsDisclosure';
import { MiBoSettingLabel } from './MiBoHosts';
import { Button } from '../components/Button';
import { useEffect, useRef, useState } from 'react';
import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { Play, Square } from 'lucide-react-native';
import { voiceSample } from '../mibo/voice-samples';
import { AppState, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Typography';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { PickerSurface } from '../components/PickerSurface';
import { CheckIcon, ChevronIcon } from '../components/icons';
import { mobileVoiceOptions, saveCustomVoice, removeCustomVoice, isCustomVoiceId, clearLocalVoiceCredential, localVoiceCredentialProblem, readLocalVoiceConnection, readLocalVoiceSettings,
  saveLocalVoice, saveLocalVoiceCredential, selectLocalVoiceProvider, type LocalVoiceSettings, voiceSelectionKey, type LocalVoiceSelection } from '../mibo/voice-settings';
import { fontSize, radius, space, type ThemeColors } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';

const models=[
  {id:'qwen',name:'千问 Qwen · Audio 4.0 Realtime Preview',detail:''},
  {id:'openai12',name:'OpenAI · GPT-Live-1.2',detail:''},
  {id:'openai',name:'OpenAI · GPT-Live-1.1',detail:''},
] as const;

export function MiBoLocalVoiceSettings(){
  const styles=useThemedStyles(makeStyles),{colors,effectiveMode}=useTheme(),insets=useSafeAreaInsets();
  const [current,update]=useState<LocalVoiceSettings>(),[draft,setDraft]=useState(''),[workspace,setWorkspace]=useState('');
  const [picker,setPicker]=useState<'provider'|'voice'>(),[hint,setHint]=useState(''),[busy,setBusy]=useState(false);
  const [customOpen,setCustomOpen]=useState(false),[voiceName,setVoiceName]=useState(''),[voiceId,setVoiceId]=useState('');
  const [playing,setPlaying]=useState<string>(),[previewError,setPreviewError]=useState(false);
  const preview=useRef<{player:AudioPlayer; unsubscribe:()=>void} | null>(null);
  function stopPreview(){
    const active=preview.current;
    if(!active)return;
    preview.current=null;
    active.unsubscribe();
    active.player.release();
    setPlaying(undefined);
  }
  function closePicker(){
    stopPreview();
    setPreviewError(false);
    setPicker(undefined);
  }
  function togglePreview(id:string,source:number){
    stopPreview();
    setPreviewError(false);
    if(playing===id)return;
    try{
      const player=createAudioPlayer(source);
      preview.current={player,unsubscribe:()=>{}};
      const sub=player.addListener('playbackStatusUpdate',status=>{
        if(preview.current?.player!==player)return;
        if(status.didJustFinish||status.error){
          stopPreview();
          setPreviewError(!!status.error);
        }
      });
      preview.current.unsubscribe=()=>sub.remove();
      setPlaying(id);
      player.play();
    }catch{
      stopPreview();
      setPreviewError(true);
    }
  }
  useEffect(()=>{
    const sub=AppState.addEventListener('change',state=>{if(state!=='active')stopPreview();});
    return ()=>{sub.remove();stopPreview();};
  },[]);
  const clearEditor=()=>{setVoiceName('');setVoiceId('');};
  const alive=useRef(false),saving=useRef(false);
  useEffect(()=>{alive.current=true;let keep=true;
    void readLocalVoiceSettings().then(value=>{if(keep){update(value);setWorkspace(value.profile.workspaceId??'');}}).catch(()=>{
      if(keep)setHint('无法读取手机安全存储');
    });return()=>{keep=false;alive.current=false;};
  },[]);
  async function change(action:()=>Promise<void>,message:string,resetDraft=false){
    if(!current||saving.current)return;
    saving.current=true;setBusy(true);setHint('');closePicker();
    try{await action();const next=await readLocalVoiceSettings();if(alive.current){
      update(next);if(resetDraft){setDraft('');setWorkspace(next.profile.workspaceId??'');setCustomOpen(false);clearEditor();}setHint(message);
    }}catch{if(alive.current)setHint('未能保存到手机安全存储，请重试');}
    finally{saving.current=false;if(alive.current)setBusy(false);}
  }
  const provider=current?.provider??'openai',profile=current?.profile,disabled=!current||busy;
  const selectedModel=voiceSelectionKey(provider,current?.model);
  const voices=mobileVoiceOptions(provider,current?.customVoices),selectedVoice=voices.find(v=>v.id===profile?.voice);
  const options=picker==='provider'?models:voices;
  function openRow(label:string,value:string,kind:'voice'|'provider'){
    return <Pressable disabled={disabled} accessibilityRole="button" accessibilityLabel={label+'，'+value}
      style={styles.row} onPress={()=>setPicker(kind)}><Text style={styles.label}>{label}</Text>
      <Text numberOfLines={1} style={styles.value}>{value}</Text><ChevronIcon size={15}/></Pressable>;
  }
  return <>

      {openRow('全双工模型',models.find(model=>model.id===selectedModel)!.name,'provider')}

      {openRow('音色',selectedVoice ? (provider==='qwen' ? selectedVoice.name+' · '+selectedVoice.detail : selectedVoice.name) : '—','voice')}
      {provider==='openai'&&<>
        <Pressable style={styles.row} accessibilityRole="button" accessibilityState={{expanded:customOpen}} disabled={disabled}
          onPress={()=>setCustomOpen(!customOpen)}><Text style={styles.label}>自定义音色</Text><ChevronIcon size={15} direction={customOpen?'down':'right'}/></Pressable>
        {customOpen&&<View style={styles.editor}>
          {current?.customVoices?.map(v=><View key={v.id} style={styles.row}>
            <Text style={[styles.label,styles.option]} numberOfLines={1}>{v.name}</Text>
            <Button compact secondary label="编辑" disabled={disabled} onPress={()=>{setVoiceId(v.id);setVoiceName(v.name);}}/>
            <Button compact secondary danger label="删除" disabled={disabled} onPress={()=>void change(async()=>{
              await removeCustomVoice(v.id);if(voiceId===v.id)clearEditor();
            },'已删除音色')}/>
          </View>)}
          <TextInput accessibilityLabel="音色名称" placeholder="名称" editable={!disabled} value={voiceName} onChangeText={setVoiceName}
            style={styles.field} placeholderTextColor={colors.textMuted} keyboardAppearance={effectiveMode}/>
          <View style={styles.actions}>
            <Button compact secondary label={voiceId?'更换音色 ID':'粘贴音色 ID'} disabled={disabled} onPress={async()=>{
              try {const id=(await getStringAsync()).trim();if(!isCustomVoiceId(id)){setHint('请复制 voice_ 开头的音色 ID');return;}
                setVoiceId(id);setHint('');}catch{setHint('无法读取剪贴板');}
            }}/>
            <Button compact label={current?.customVoices?.some(v=>v.id===voiceId)?'保存名称':'添加音色'}
              disabled={disabled||!voiceId||!voiceName.trim()} onPress={()=>void change(async()=>{
                await saveCustomVoice(voiceId,voiceName);clearEditor();
              },'已保存音色')}/>
          </View>
        </View>}
      </>}

      <SettingsDisclosure key={provider} label="通话密钥" summary={!current ? '读取中' : profile?.configured ? '已配置' : '未配置'}>
      <View style={styles.editor}>
        {provider==='qwen'&&<><Text style={styles.label}>北京工作空间 ID</Text>
          <TextInput editable={!disabled} accessibilityLabel="北京工作空间 ID" placeholder="工作空间 ID" value={workspace}
            onChangeText={v=>{setWorkspace(v);setHint('');}} autoCapitalize="none" autoCorrect={false} maxLength={63}
            style={styles.field} placeholderTextColor={colors.textMuted} keyboardAppearance={effectiveMode}/></>}
        <MiBoSettingLabel title={(provider==='qwen'?'阿里云百炼':'OpenAI')+' API Key'} detail="密钥仅保存在这台手机上。通话时手机直接连接语音服务，试听内置音色不需要密钥。"/>
        <CredentialInput key={provider} accessibilityLabel="全双工 API Key" configured={!!profile?.configured} savedLength={profile?.keyLength}
          readLocal={async () => {
            const saved = await readLocalVoiceConnection();
            return saved?.provider === provider ? saved.apiKey : '';
          }}
          editable={!disabled} value={draft} placeholder="输入 API Key"
          onChangeText={v=>{setDraft(v);setHint('');}} autoCapitalize="none" autoCorrect={false} maxLength={512}
          style={[styles.field, styles.keyField]} placeholderTextColor={colors.textMuted} keyboardAppearance={effectiveMode}/>
        <View style={styles.actions}>{profile?.configured&&<Button compact secondary danger label="移除密钥" disabled={disabled}
          onPress={()=>void change(()=>clearLocalVoiceCredential(provider),'已移除此供应商的密钥',true)} />}
          <Button compact tone="mist" label="保存密钥" disabled={disabled||!draft.trim()} onPress={()=>{
            const problem=localVoiceCredentialProblem(provider,draft,workspace);if(problem){setHint(problem);return;}
            void change(()=>saveLocalVoiceCredential(provider,draft,workspace),'已保存到此手机',true);
          }} /></View>
      </View>
      </SettingsDisclosure>
      {!!hint && <Text accessibilityLiveRegion="polite" style={[styles.sub,styles.status]}>{uiCopy(hint)}</Text>}
    {picker&&<Modal transparent animationType="fade" onRequestClose={closePicker}>
      <View style={styles.overlay}><Pressable style={StyleSheet.absoluteFill} accessibilityLabel="关闭选项" onPress={closePicker}/>
        <PickerSurface radius={24} neutral style={[styles.sheet,{marginBottom:Math.max(10,insets.bottom)}]} contentStyle={{flexShrink:1}}>
          <View style={styles.row}><Text accessibilityRole="header" style={styles.label}>{picker==='provider'?'全双工模型':'通话音色'}</Text>
            <Button compact secondary label="完成" onPress={closePicker} />
          </View>
          {previewError&&<Text accessibilityLiveRegion="polite" style={[styles.sub,styles.failure]}>无法播放试听音频，请重试</Text>}
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">{options.map(v=>{
            const checked=v.id===(picker==='provider'?selectedModel:profile?.voice);
            const source=picker==='voice'?voiceSample(provider,v.id):undefined;
            const active=playing===v.id;
            const Icon=active?Square:Play;
            return <View key={v.id} style={styles.choice}>
              <Pressable accessibilityRole="radio" accessibilityState={{checked}}
                style={({pressed})=>[styles.row,styles.select,pressed&&styles.pressed]}
              onPress={()=>{if(checked){closePicker();return;}if(picker==='provider')void change(()=>selectLocalVoiceProvider(v.id as LocalVoiceSelection),'下次通话使用所选模型',true);
                else void change(()=>saveLocalVoice(provider,v.id),'下次通话使用所选音色');}}>
              <View style={styles.option}><Text style={styles.label}>{v.name}</Text>{v.detail?<Text style={styles.sub}>{v.detail}</Text>:null}</View>
              {checked&&<CheckIcon size={17} color={colors.textPrimary}/>}
              </Pressable>
              {source!==undefined&&<Pressable accessibilityRole="button"
                accessibilityLabel={(active?'停止试听 ':'试听 ')+v.name}
                onPress={()=>togglePreview(v.id,source)}
                style={({pressed})=>[styles.play,(active||pressed)&&styles.pressed]}>
                <Icon size={16} color={active?colors.textPrimary:colors.textSecondary} fill={active?colors.textPrimary:'none'}/>
              </Pressable>}
            </View>;})}</ScrollView>
        </PickerSurface></View>
    </Modal>}
  </>;
}
const makeStyles=(c:ThemeColors)=>StyleSheet.create({
  choice:{flexDirection:'row',alignItems:'center',paddingRight:space.s2},
  select:{flex:1,borderRadius:radius.lg},
  play:{width:44,height:44,alignItems:'center',justifyContent:'center',borderRadius:22},
  pressed:{backgroundColor:c.surfaceAlt},failure:{paddingHorizontal:space.s4},
  status:{paddingHorizontal:space.s4,paddingBottom:space.s3},
  row:{minHeight:52,flexDirection:'row',gap:space.s2,paddingVertical:space.s2,paddingHorizontal:space.s4,alignItems:'center',justifyContent:'space-between'},
  label:{fontSize:fontSize.body,color:c.textPrimary},value:{flex:1,textAlign:'right',color:c.textSecondary,fontSize:fontSize.sm},
  option:{flex:1,gap:3},sub:{color:c.textSecondary,fontSize:fontSize.caption},
  editor:{padding:space.s4,gap:space.s2},field:{minHeight:42,paddingHorizontal:space.s3,color:c.textPrimary,backgroundColor:c.surfaceAlt,borderRadius:radius.lg},
  keyField:{backgroundColor:c.settingsKeyBg},
  actions:{flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:space.s4,paddingVertical:space.s2},
  sheet:{maxHeight:'74%',marginHorizontal:8,overflow:'hidden',paddingBottom:space.s3},list:{flexGrow:0,flexShrink:1},
  overlay:{flex:1,justifyContent:'flex-end',backgroundColor:c.overlay},
});
