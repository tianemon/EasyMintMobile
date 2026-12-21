import { SvgXml } from 'react-native-svg';
import type { MintBotStyle } from '../mibo/types';
import { portraits } from './mibo-tab-art';

export function miboTabPortrait(style?: MintBotStyle): keyof typeof portraits {
  return style === 'catgirl-nap' ? 'catgirl'
    : style && Object.hasOwn(portraits, style) ? style : 'maid';
}

export function MiBoTabIcon({ style, size, selected }: { style?: MintBotStyle; size: number; selected: boolean }) {
  const pair = portraits[miboTabPortrait(style)];
  return <SvgXml width={size} height={size} xml={selected ? pair.smile : pair.open} />;
}
