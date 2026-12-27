import { Image, Pressable, View } from 'react-native';
import type { MintBotStyle } from '../mibo/types';

// MiBo_transparent 原画统一取景，只按头部水平中心平移，不为长辫单独缩放。
const CROP_WIDTH = 540;
const CROP_HEIGHT = 392;
const cat = { source: require('../../assets/mibo/chat/cat.png'), center: 308 };
const portraits = {
  maid: { source: require('../../assets/mibo/chat/maid.png'), center: 341 },
  catgirl: cat,
  'catgirl-nap': cat,
  builder: { source: require('../../assets/mibo/chat/builder.png'), center: 269 },
  energy: { source: require('../../assets/mibo/chat/energy.png'), center: 284 },
  teacher: { source: require('../../assets/mibo/chat/teacher.png'), center: 260 },
  overtime: { source: require('../../assets/mibo/chat/overtime.png'), center: 253 },
} satisfies Record<MintBotStyle, { source: number; center: number }>;

export function MiBoChatAvatar({ appearance = 'maid', size, onPress }: {
  appearance?: MintBotStyle; size: number; onPress?: () => void;
}) {
  const { source, center } = Object.hasOwn(portraits, appearance) ? portraits[appearance] : portraits.maid;
  const asset = Image.resolveAssetSource(source);
  if (!asset?.width || !asset.height) return null;
  const { width, height } = asset;
  const scale = size / CROP_WIDTH;
  const avatar = <View style={{ width: size, height: size, justifyContent: 'center' }}>
    <View style={{ width: size, height: CROP_HEIGHT * scale, overflow: 'hidden' }}>
      <Image source={source} fadeDuration={0} resizeMethod="resize"
        style={{ position: 'absolute', top: 0, left: size / 2 - center * scale, width: width * scale, height: height * scale }} />
    </View>
  </View>;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel="MiBo 形象" hitSlop={6}
    onPress={onPress}>{avatar}</Pressable> : avatar;
}
