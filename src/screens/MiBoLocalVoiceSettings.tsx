import { uiCopy } from '../components/ui-copy';
import { Button } from '../components/Button';
import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text, TextInput } from '../components/Typography';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Glass } from '../components/Glass';
import { PickerSurface } from '../components/PickerSurface';
import { CheckIcon, ChevronIcon } from '../components/icons';
import { mobileVoiceOptions, clearLocalVoiceCredential, localVoiceCredentialProblem, localVoiceModels, readLocalVoiceSettings,
  saveLocalVoice, saveLocalVoiceCredential, selectLocalVoiceProvider, type LocalVoiceSettings, type LocalVoiceProvider } from '../mibo/voice-settings';
import { fontSize, radius, space, type ThemeColors } from '../theme/tokens';
import { useTheme, useThemedStyles } from '../theme/theme-context';

type Option={id:string;name:string;detail:string};
const models:Option[]=[{id:'openai',name:'OpenAI',detail:localVoiceModels.openai},{id:'qwen',name:'阿里云百炼',detail:localVoiceModels.qwen}];

export function MiBoLocalVoiceSettings(){
  const styles=useThemedStyles(makeStyles),{colors,effectiveMode}=useTheme(),insets=useSafeAreaInsets();
  const [current,update]=useState<LocalVoiceSettings>(),[draft,setDraft]=useState(''),[workspace,setWorkspace]=useState('');
  const [picker,setPicker]=useState<'provider'|'voice'>(),[hint,setHint]=useState(''),[busy,setBusy]=useState(false);
  const alive=useRef(false),saving=useRef(false);
  useEffect(()=>{alive.current=true;let keep=true;
    void readLocalVoiceSettings().then(value=>{if(keep){update(value);setWorkspace(value.profile.workspaceId??'');}}).catch(()=>{
      if(keep)setHint('无法读取手机安全存储');
    });return()=>{keep=false;alive.current=false;};
  },[]);
  async function change(action:()=>Promise<void>,message:string,resetDraft=false){
    if(!current||saving.current)return;
    saving.current=true;setBusy(true);setHint('');setPicker(undefined);
    try{await action();const next=await readLocalVoiceSettings();if(alive.current){
      update(next);if(resetDraft){setDraft('');setWorkspace(next.profile.workspaceId??'');}setHint(message);
    }}catch{if(alive.current)setHint('未能保存到手机安全存储，请重试');}
    finally{saving.current=false;if(alive.current)setBusy(false);}
  }
  const provider=current?.provider??'openai',profile=current?.profile,disabled=!current||busy;
  const voices=mobileVoiceOptions(provider),selectedVoice=voices.find(v=>v.id===profile?.voice);
  const options=picker==='provider'?models:voices;
  function openRow(label:string,value:string,kind:'voice'|'provider'){
    return <Pressable disabled={disabled} accessibilityRole="button" accessibilityLabel={label+'，'+value}
      style={styles.row} onPress={()=>setPicker(kind)}><Text style={styles.label}>{label}</Text>
      <Text numberOfLines={1} style={styles.value}>{value}</Text><ChevronIcon size={15}/></Pressable>;
  }
  return <>
    <Text style={styles.group}>通话设置</Text>
    <Glass variant="frosted" radius={16} elevated={false} style={styles.card}>
      {openRow('模型',localVoiceModels[provider],'provider')}
      <View style={styles.divider}/>
      {openRow('音色',selectedVoice?.name??'—','voice')}
      <View style={styles.divider}/>
      <View style={styles.editor}>
        {provider==='qwen'&&<><Text style={styles.label}>北京工作空间 ID</Text>
          <TextInput editable={!disabled} accessibilityLabel="北京工作空间 ID" placeholder="工作空间 ID" value={workspace}
            onChangeText={v=>{setWorkspace(v);setHint('');}} autoCapitalize="none" autoCorrect={false} maxLength={63}
            style={styles.field} placeholderTextColor={colors.textMuted} keyboardAppearance={effectiveMode}/></>}
        <Text style={styles.label}>{provider==='qwen'?'阿里云百炼':'OpenAI'} API Key</Text>
        <TextInput accessibilityLabel="全双工 API Key" secureTextEntry autoComplete="off" importantForAutofill="no"
          editable={!disabled} value={draft} placeholder={profile?.configured?'••••••••':'输入 API Key'}
          onChangeText={v=>{setDraft(v);setHint('');}} autoCapitalize="none" autoCorrect={false} maxLength={512}
          style={[styles.field, styles.keyField]} placeholderTextColor={colors.textMuted} keyboardAppearance={effectiveMode}/>
        <View style={styles.actions}>{profile?.configured&&<Button compact secondary danger label="移除密钥" disabled={disabled}
          onPress={()=>void change(()=>clearLocalVoiceCredential(provider),'已移除此模型的密钥',true)} />}
          <Button compact tone="mist" label="保存密钥" disabled={disabled||!draft.trim()} onPress={()=>{
            const problem=localVoiceCredentialProblem(provider,draft,workspace);if(problem){setHint(problem);return;}
            void change(()=>saveLocalVoiceCredential(provider,draft,workspace),'已保存到此手机',true);
          }} /></View>
        <Text accessibilityLiveRegion="polite" style={styles.sub}>{uiCopy(hint)||'手机直接连接语音供应商；密钥仅保存在本机，不发送给 MiBo 主机'}</Text>
      </View>
    </Glass>
    {picker&&<Modal transparent animationType="fade" onRequestClose={()=>setPicker(undefined)}>
      <View style={styles.overlay}><Pressable style={StyleSheet.absoluteFill} accessibilityLabel="关闭选项" onPress={()=>setPicker(undefined)}/>
        <PickerSurface radius={24} style={[styles.sheet,{marginBottom:Math.max(10,insets.bottom)}]} contentStyle={{flexShrink:1}}>
          <View style={styles.row}><Text accessibilityRole="header" style={styles.label}>{picker==='provider'?'全双工模型':'通话音色'}</Text>
            <Button compact secondary label="完成" onPress={()=>setPicker(undefined)} />
          </View>
          <ScrollView style={styles.list} keyboardShouldPersistTaps="handled">{options.map(v=>{
            const checked=v.id===(picker==='provider'?provider:profile?.voice);
            return <Pressable key={v.id} accessibilityRole="radio" accessibilityState={{checked}} style={styles.row}
              onPress={()=>{if(checked){setPicker(undefined);return;}if(picker==='provider')void change(()=>selectLocalVoiceProvider(v.id as LocalVoiceProvider),'下次通话使用所选模型',true);
                else void change(()=>saveLocalVoice(provider,v.id),'下次通话使用所选音色');}}>
              <View style={styles.option}><Text style={styles.label}>{v.name}</Text><Text style={styles.sub}>{v.detail}</Text></View>
              {checked&&<CheckIcon size={17} color={colors.accent}/>}
            </Pressable>;})}</ScrollView>
        </PickerSurface></View>
    </Modal>}
  </>;
}
const makeStyles=(c:ThemeColors)=>StyleSheet.create({
  group:{paddingLeft:4,paddingTop:18,paddingBottom:8,fontSize:fontSize.caption,letterSpacing:0.4,color:c.textSecondary},
  card:{overflow:'hidden'},row:{minHeight:48,flexDirection:'row',gap:space.s2,paddingVertical:space.s2,paddingHorizontal:space.s4,alignItems:'center',justifyContent:'space-between'},
  label:{fontSize:fontSize.body,color:c.textPrimary},value:{flex:1,textAlign:'right',color:c.textSecondary,fontSize:fontSize.sm},
  option:{flex:1,gap:3},sub:{color:c.textSecondary,fontSize:fontSize.caption},
  divider:{marginHorizontal:space.s4,height:StyleSheet.hairlineWidth,backgroundColor:c.settingsDivider},
  editor:{padding:space.s4,gap:space.s2},field:{minHeight:42,paddingHorizontal:space.s3,color:c.textPrimary,backgroundColor:c.surfaceAlt,borderRadius:radius.lg},
  keyField:{backgroundColor:c.settingsKeyBg},
  actions:{flexDirection:'row',alignItems:'center',justifyContent:'flex-end',gap:space.s4,paddingVertical:space.s2},
  sheet:{maxHeight:'74%',marginHorizontal:8,overflow:'hidden',paddingBottom:space.s3},list:{flexGrow:0,flexShrink:1},
  overlay:{flex:1,justifyContent:'flex-end',backgroundColor:c.overlay},
});
