import { ProbeImage } from './GlassProbe';
import { useEffect, useState } from 'react';
import { AccessibilityInfo, AppState, Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { dotBackground, motionFor, sampleDots } from '../session/image-dot-motion';
import { imageCalls, useGeneratedImages } from '../session/generated-images';
import type { TurnView } from '../session/turns';
import { useTheme } from '../theme/theme-context';
import { radius } from '../theme/tokens';
import { Text } from './Typography';

export function ImageDots({ id }: { id: string }) {
  const { effectiveMode } = useTheme();
  const [start] = useState(() => performance.now());
  const [paths, setPaths] = useState<[string, string][]>([]);
  useEffect(() => {
    const motion = motionFor(id);
    let reduced = false,
      frame = 0,
      last = -Infinity,
      active = true;
    const tick = (now: number) => {
      if (!active || AppState.currentState !== 'active') return;
      if (now - last >= 50) {
        last = now;
        // Batch same-colour dots into a single SVG path instead of updating 299 native views.
        const byColor = new Map<string, string>();
        sampleDots(
          motion,
          reduced ? 1.06 : (now - start) / 1000,
          (x, y, r, fill) => {
            const a = r.toFixed(2),
              b = (2 * r).toFixed(2);
            byColor.set(
              fill,
              (byColor.get(fill) ?? '') +
                `M${(y - r).toFixed(2)} ${x.toFixed(2)}a${a} ${a} 0 1 0 ${b} 0a${a} ${a} 0 1 0 -${b} 0`,
            );
          },
          effectiveMode,
        );
        setPaths([...byColor]);
      }
      if (!reduced) frame = requestAnimationFrame(tick);
    };
    const resume = () => {
      cancelAnimationFrame(frame);
      last = -Infinity;
      tick(performance.now());
    };
    const motionChange = (value: boolean) => {
      reduced = value;
      resume();
    };
    const app = AppState.addEventListener('change', resume);
    const pref = AccessibilityInfo.addEventListener('reduceMotionChanged', motionChange);
    void AccessibilityInfo.isReduceMotionEnabled().then(motionChange).catch(resume);
    return () => {
      active = false;
      cancelAnimationFrame(frame);
      app.remove();
      pref.remove();
    };
  }, [id, effectiveMode, start]);
  return (
    <View
      style={[styles.canvas, { backgroundColor: dotBackground[effectiveMode] }]}
      accessible
      accessibilityLabel="正在生成图像"
    >
      <Svg width={108} height={192} viewBox="0 0 180 320">
        {paths.map(([fill, d]) => (
          <Path key={fill} fill={fill} d={d} />
        ))}
      </Svg>
    </View>
  );
}
function Result({ id, finished }: { id: string; finished: boolean }) {
  const [selected, select] = useState('');
  const [started] = useState(!finished);
  const images = useGeneratedImages(id, finished);
  if (!images) return started ? <ImageDots id={id} /> : null;
  if (!images.length) return <Text>图片暂不可用</Text>;
  return (
    <View>
      {images.map((uri, i) => (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={'生成图像 ' + (i + 1)}
          key={i}
          onPress={() => select(uri)}
        >
          <Image source={{ uri }} style={styles.image} resizeMode="contain" />
        </Pressable>
      ))}
      {!!selected && (
        <Modal transparent animationType="fade" onRequestClose={() => select('')}>
          <ProbeImage><Pressable style={styles.modal} onPress={() => select('')} accessibilityLabel="关闭图片">
            <Image source={{ uri: selected }} style={styles.large} resizeMode="contain" />
          </Pressable></ProbeImage>
        </Modal>
      )}
    </View>
  );
}
export function GeneratedImages({ turn }: { turn: TurnView }) {
  return (
    <>
      {imageCalls(turn).map(([id, finished]) => (
        <Result key={id} id={id} finished={finished} />
      ))}
    </>
  );
}
const styles = StyleSheet.create({
  canvas: { width: 108, height: 192, borderRadius: radius.lg, overflow: 'hidden' },
  image: { width: 260, maxWidth: '100%', height: 280, borderRadius: radius.lg },
  large: { width: '100%', height: '100%' },
  modal: { flex: 1, backgroundColor: 'rgba(0,0,0,.84)' },
});
