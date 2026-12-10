import { Image, Pressable, StyleSheet, View } from 'react-native';
import type { MintBotStyle } from '../mibo/types';

/**
 * MiBo 的静态头像。
 *
 * 桌面端 `MiBoAvatar` 的非 companion 分支就是「从 `<style>-idle.png` 里裁一块」：
 * 图集格子 192×208，按每种形象的眼睛坐标与裁剪边长定位。动态形象（眨眼、挥手、视线跟随、
 * 小憩陪伴）要 atlas 与整套动画，这里**不做**——手机端只要一个认得出是谁的头像。
 *
 * `catgirl-nap` 没有 idle 图（只有 atlas），先复用 catgirl 的：两者是同一形象的不同状态。
 */
const CELL_WIDTH = 192;
const CELL_HEIGHT = 208;

/** [眼睛 x, 眼睛 y, 裁剪边长]（桌面端 `mibo-art.ts` 的 `faces`，去掉只给动态形象用的 crownY） */
const FACES: Record<Exclude<MintBotStyle, 'catgirl-nap'>, readonly [number, number, number]> = {
  maid: [96, 67, 112], energy: [107, 62, 122], overtime: [98, 64, 110],
  builder: [96, 62, 104], teacher: [98, 55, 100], catgirl: [94, 79, 96],
};

const POSTERS: Record<Exclude<MintBotStyle, 'catgirl-nap'>, number> = {
  maid: require('../../assets/mibo/mibo-idle.png'),
  energy: require('../../assets/mibo/energy-idle.png'),
  overtime: require('../../assets/mibo/overtime-idle.png'),
  builder: require('../../assets/mibo/builder-idle.png'),
  teacher: require('../../assets/mibo/teacher-idle.png'),
  catgirl: require('../../assets/mibo/catgirl-idle.png'),
};

type MiBoAvatarProps = {
  size: number;
  style?: MintBotStyle;
  /** 给了就把头像做成按钮（桌面端点头像进形象设置） */
  onPress?: () => void;
};

function avatarCrop(style: MintBotStyle = 'maid') {
  const key = style === 'catgirl-nap' ? 'catgirl' : style;
  const [eyeX, eyeY, crop] = FACES[key];
  return { source: POSTERS[key], x: eyeX - crop / 2, y: Math.max(0, eyeY - crop * 0.6), crop };
}

export function nativeMiBoAvatar(style?: MintBotStyle) {
  const { source, x, y, crop } = avatarCrop(style);
  return { resource: Image.resolveAssetSource(source)?.uri ?? '', x: Math.round(x), y: Math.round(y), crop };
}

export function MiBoAvatar({ size, style, onPress }: MiBoAvatarProps) {
  const { source, x, y, crop } = avatarCrop(style);
  const scale = size / crop;
  const avatar = (
    <View style={[styles.frame, { width: size, height: size, borderRadius: size / 2 }]}>
      <Image source={source} resizeMode="cover" style={{
        width: CELL_WIDTH * scale, height: CELL_HEIGHT * scale,
        transform: [
          { translateX: -x * scale },
          { translateY: -y * scale },
        ],
      }} />
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" accessibilityLabel="MiBo 形象" onPress={onPress}>{avatar}</Pressable> : avatar;
}

const styles = StyleSheet.create({
  frame: { overflow: 'hidden' },
});
