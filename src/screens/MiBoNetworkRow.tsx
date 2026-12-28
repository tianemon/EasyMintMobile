import { useEffect, useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, View, useWindowDimensions, type ViewInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CircleHelp } from 'lucide-react-native';
import Svg, { Line } from 'react-native-svg';
import MiBoLinkNative from '../../modules/mibo-link';
import { Text } from '../components/Typography';
import { useTheme, useThemedStyles } from '../theme/theme-context';
import { fontSize, radius, space, type ThemeColors } from '../theme/tokens';

const labels = {direct:'远程直连',relay:'远程中继',remote:'远程连接',local:'局域网'};
export function MiBoNetworkRow({device,remote,offline}:{device:string;remote:boolean;offline:boolean}) {
  const s=useThemedStyles(styles),{colors}=useTheme(), insets=useSafeAreaInsets();
  const {width,height}=useWindowDimensions();
  const anchor=useRef<ViewInstance>(null);
  const [at,place]=useState<{x:number;y:number;bottom:number}>();
  const [route,setRoute]=useState<keyof typeof labels>('remote');
  useEffect(()=>{
    if(!at||offline||!remote||!MiBoLinkNative.remotePath)return;
    let alive=true;
    const refresh=()=>void MiBoLinkNative.remotePath?.(device).then(value=>{
      if(alive)setRoute(value==='direct'||value==='relay'?value:'remote');
    }).catch(()=>{if(alive)setRoute('remote');});
    refresh();
    const timer=setInterval(refresh,4000);
    return ()=>{alive=false;clearInterval(timer);};
  },[at,offline,device,remote]);
  useEffect(()=>{place(undefined);},[width,height,device]);
  const close=()=>place(undefined);
  const margin=space.s4;
  const cardWidth=Math.min(340,width-insets.left-insets.right-2*margin);
  const above=at && at.y-insets.top>height-at.bottom-insets.bottom;
  const position=at&&{
    width:cardWidth,left:Math.max(insets.left+margin,Math.min(at.x,width-insets.right-margin-cardWidth)),
    ...(above?{bottom:height-at.y+space.s1,maxHeight:at.y-insets.top-margin}
      :{top:at.bottom+space.s1,maxHeight:height-insets.bottom-at.bottom-margin}),
  };
  return <View style={s.row}>
    <Pressable ref={anchor} accessibilityRole="button" accessibilityLabel="联网方式" accessibilityState={{expanded:!!at}}
      onPress={()=>anchor.current?.measureInWindow((x,y,_w,h)=>place({x,y,bottom:y+h}))}
      style={({pressed})=>[s.trigger,pressed&&s.pressed]}>
      <View>
        <Text style={s.title}>联网方式</Text>
        <Svg height={2} width="100%" style={s.dash} pointerEvents="none">
          <Line x1={0} x2="100%" y1={1} y2={1} stroke={colors.textSecondary} strokeDasharray="3 3"/>
        </Svg>
      </View>
      <CircleHelp size={17} strokeWidth={1.8} color={colors.textSecondary}/>
    </Pressable>
    <Text style={s.value}>{offline?'未连接':labels[remote?'remote':'local']}</Text>
    {at&&<Modal transparent visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={close}>
      <Pressable style={[StyleSheet.absoluteFill,s.mask]} accessibilityRole="button" accessibilityLabel="关闭说明" onPress={close}/>
      <ScrollView style={[s.popover,position]} contentContainerStyle={s.copy} accessibilityViewIsModal>
        <Text style={s.heading}>{remote && !offline && route!=='remote'?labels[route]:'联网方式'}</Text>
        <Text style={s.text}>在 Mac 的「设置 → MiBo → MiBo 主机」打开「远程访问」，局域网接入会自动开启。首次在同一网络配对，已配对的打开一次 App 即可。</Text>
        <Text style={s.text}>两端正常联网，电脑保持唤醒并运行 EasyMint 和 MiBo。无需公网 IP 或系统 VPN。</Text>
        <Text style={s.text}>优先使用局域网。外出时 EasyTier 尝试直连，必要时通过免费公共节点转发加密数据。节点不可用时可能连不上。</Text>
        <Pressable accessibilityRole="button" onPress={close} style={({pressed})=>[s.close,pressed&&s.pressed]}>
          <Text style={s.title}>知道了</Text>
        </Pressable>
      </ScrollView>
    </Modal>}
  </View>;
}

const styles=(c:ThemeColors)=>StyleSheet.create({
  row:{minHeight:52,flexDirection:'row',alignItems:'center',justifyContent:'space-between',paddingHorizontal:space.s4,gap:space.s2},
  trigger:{flexDirection:'row',alignItems:'center',gap:space.s2,minHeight:44,marginLeft:-space.s2,paddingHorizontal:space.s2,borderRadius:radius.lg},
  title:{fontSize:fontSize.base,color:c.textPrimary},
  dash:{position:'absolute',left:0,bottom:-4},
  value:{fontSize:fontSize.sm,color:c.textSecondary,flexShrink:1},
  pressed:{backgroundColor:c.surfaceHover},
  mask:{backgroundColor:c.overlay},
  popover:{position:'absolute',backgroundColor:c.elevated,borderRadius:radius.lg},
  copy:{gap:space.s3,padding:space.s4},
  heading:{fontWeight:'600',fontSize:fontSize.base,color:c.textPrimary},
  text:{fontSize:fontSize.body,lineHeight:22,color:c.textPrimary},
  close:{alignSelf:'flex-end',justifyContent:'center',minHeight:40,paddingHorizontal:space.s3,backgroundColor:c.successSoft,borderRadius:radius.lg},
});
