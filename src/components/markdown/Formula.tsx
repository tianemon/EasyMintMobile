import { createContext, memo, useContext, useMemo } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { Text } from '../Typography';
import { fontSize } from '../../theme/tokens';
import { useTheme } from '../../theme/theme-context';

export const UserInk = createContext<string | undefined>(undefined);

export const Formula = memo(function Formula({ tex, raw, display = false, block = false }: {
  tex: string; raw: string; display?: boolean; block?: boolean;
}) {
  const shape = useMemo(() => (require('./math-svg') as typeof import('./math-svg')).formulaSvg(tex, display), [tex, display]);
  const { colors } = useTheme(), userInk = useContext(UserInk);
  const { fontScale, width: screenWidth } = useWindowDimensions();
  const color = userInk ?? colors.textPrimary;
  if (!shape) return <Text style={{color}}>{raw}</Text>;
  const em = fontSize.base * fontScale;
  const width = shape.emWidth * em, height = shape.emHeight * em;
  const glyph = <SvgXml xml={shape.xml} width={width} height={height} color={color} fallback={<Text style={{color}}>{raw}</Text>} />;
  // A numeric width contributes to a shrink-wrapped bubble's intrinsic size.
  // Only oversized formulas need a nested horizontal scroll view.
  const limit = screenWidth * 0.7;
  if (width > limit) return <View accessible accessibilityLabel={tex} style={{width:limit,maxWidth:'100%',height}}>
    <ScrollView horizontal style={{flexGrow:0,flexShrink:0}}>{glyph}</ScrollView>
  </View>;
  return <View accessible accessibilityLabel={tex} style={[{width,height}, block
    ? {alignSelf:'center'} : {transform:[{translateY:shape.emDepth * em}]}]}>{glyph}</View>;
});
