import {useEffect,useState} from 'react';
import {Pressable, StyleSheet, View} from 'react-native';
import {CircleAlert, CircleCheck, WifiOff, X} from 'lucide-react-native';
import {Text} from './Typography';
import {uiCopy} from './ui-copy';
import {useTheme} from '../theme/theme-context';
import {fontSize,space} from '../theme/tokens';

type Props = {
  text:string;
  top:number;
  kind?:'network'|'error'|'success';
  action?:{label:string;onPress:()=>void};
  onDismiss?:()=>void;
};

// Connection failures belong to the transport. Don't expose a tunnel URL or Java error as product copy.
export function noticeCopy(text:string) {
  if (/unexpected end of stream|ECONNRESET|broken pipe|socket closed|connection reset/i.test(text))
    return '连接中断，请稍后重试';
  if (/https?:\/\/127\.0\.0\.1|Failed to connect|SocketTimeout|timed out/i.test(text))
    return '暂时无法连接 MiBo';
  return uiCopy(text);
}

export function MiBoNotice({text,top,kind='error',action,onDismiss}:Props) {
  const {colors,shadow}=useTheme();
  const [hidden,hide]=useState(false);
  useEffect(()=>{
    hide(false);
    if(action || kind==='network')return;
    const timer=setTimeout(()=>{hide(true);onDismiss?.();},4000);
    return ()=>clearTimeout(timer);
  },[text,kind,action?.label,onDismiss]);
  if(hidden)return null;
  const Symbol=kind==='network'?WifiOff:kind==='success'?CircleCheck:CircleAlert;
  return <View pointerEvents="box-none" style={[styles.layer,{top:top+space.s2}]}>
    <View style={[styles.card,shadow.md,{backgroundColor:colors.elevated}]}>
      <Symbol size={18} color={kind==='error'?colors.danger:colors.textSecondary}/>
      <Text accessibilityLiveRegion="polite" style={[styles.text,{color:colors.textPrimary}]}>{noticeCopy(text)}</Text>
      {action&&<Pressable accessibilityRole="button" onPress={action.onPress}
        style={({pressed})=>[styles.action,{backgroundColor:pressed?colors.surfaceHover:colors.successSoft}]}>
        <Text style={[styles.label,{color:colors.accent}]}>{action.label}</Text>
      </Pressable>}
      <Pressable accessibilityRole="button" accessibilityLabel="关闭提示" hitSlop={4}
        style={({pressed})=>[styles.close,pressed&&{opacity:0.5}]} onPress={()=>{hide(true);onDismiss?.();}}>
        <X size={16} color={colors.textSecondary}/>
      </Pressable>
    </View>
  </View>;
}

const styles=StyleSheet.create({
  layer:{position:'absolute',left:space.s3,right:space.s3,alignItems:'center',zIndex:30},
  card:{maxWidth:'100%',flexDirection:'row',alignItems:'center',gap:space.s2,paddingLeft:14,
    paddingRight:4,paddingVertical:4,borderRadius:18},
  text:{flexShrink:1,fontSize:fontSize.sm,lineHeight:20,paddingVertical:6},
  label:{fontSize:fontSize.sm,fontWeight:'600'},
  action:{minHeight:36,paddingHorizontal:10,borderRadius:13,justifyContent:'center'},
  close:{width:34,height:38,alignItems:'center',justifyContent:'center'},
});
