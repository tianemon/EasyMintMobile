import { Image, Pressable } from 'react-native';

// Small chat icons and OS notifications are headshots of the same GLB. Never create a
// WebGL context per message; interactive character surfaces use MiBoActor instead.
const portrait = require('../../assets/mibo/maid-portrait.png');

export function nativeMiBoAvatar() {
  const { uri, width } = Image.resolveAssetSource(portrait);
  return { resource: uri, x: 0, y: 0, crop: width };
}

export function MiBoAvatar({ size, onPress }: { size: number; onPress?: () => void }) {
  const avatar = <Image source={portrait} fadeDuration={0} style={{ width: size, height: size, borderRadius: size / 2 }} />;
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel="MiBo 形象" onPress={onPress}>{avatar}</Pressable> : avatar;
}
