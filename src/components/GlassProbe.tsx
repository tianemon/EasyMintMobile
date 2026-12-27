import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Animated, PanResponder, Pressable, StyleSheet, View, type ViewInstance } from 'react-native';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { BlurTargetView } from 'expo-blur';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import { useTheme } from '../theme/theme-context';
import { Glass } from './Glass';
import { liveGlass } from './LensBackdrop';
import { Text, TextInput } from './Typography';
import { probeCenter, probeSize, type Probe, type ProbePoint } from './glass-probe';

const bridge = liveGlass ? requireOptionalNativeModule<{
  getGlassProbe(): Probe;
  addListener(event: 'onGlassProbe', handler: (value: Probe) => void): { remove(): void };
}>('MintLens') : null;

type Target = RefObject<ViewInstance | null>;
type Props = { blurTarget: Target; top?: number; bottom?: number };

/** A sibling of the sampled content. The live material and the real composer share the same Glass path. */
export function GlassProbe(props: Props) {
  const [probe, setProbe] = useState(() => bridge?.getGlassProbe());
  useEffect(() => {
    if (!bridge) return;
    const listener = bridge.addListener('onGlassProbe', setProbe);
    setProbe(bridge.getGlassProbe());
    return () => listener.remove();
  }, []);
  return probe?.visible ? <MovableProbe {...props} probe={probe} /> : null;
}

function MovableProbe({ blurTarget, probe, top = 0, bottom = 0 }: Props & { probe: Probe }) {
  const { colors } = useTheme();
  const keyboard = useKeyboardHeight();
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState('');
  const size = probeSize(frame, probe);
  const offset = useRef(new Animated.ValueXY()).current;
  const center = useRef<ProbePoint | null>(null);
  const start = useRef<ProbePoint | null>(null);
  const reset = useRef(probe.reset);
  const ready = size.width >= 32 && size.height >= 32;

  const pan = useMemo(() => {
    const place = (point: ProbePoint) => {
      const next = probeCenter(frame, size, point);
      center.current = next;
      offset.setValue({ x: next.x - size.width / 2, y: next.y - size.height / 2 });
    };
    const responder = PanResponder.create({
      onMoveShouldSetPanResponderCapture: (_, g) => !editing && g.numberActiveTouches === 1 && Math.hypot(g.dx, g.dy) > 3,
      onPanResponderGrant: e => {
        const pos = center.current;
        if (!pos) return;
        start.current = { x: e.nativeEvent.pageX - pos.x, y: e.nativeEvent.pageY - pos.y };
      },
      onPanResponderMove: e => {
        const anchor = start.current;
        if (anchor) place({ x: e.nativeEvent.pageX - anchor.x, y: e.nativeEvent.pageY - anchor.y });
      },
      onPanResponderRelease: () => { start.current = null; },
      onPanResponderTerminate: () => { start.current = null; },
      onPanResponderTerminationRequest: () => false,
    });
    return { place, handlers: responder.panHandlers };
  }, [editing, frame, offset, size.width, size.height]);

  useLayoutEffect(() => {
    if (!ready) return;
    if (reset.current !== probe.reset) {
      reset.current = probe.reset;
      center.current = null;
    }
    pan.place(center.current ?? { x: frame.width / 2, y: frame.height / 2 });
  }, [frame, pan, probe.reset, ready]);
  useEffect(() => { if (probe.circle) setEditing(false); }, [probe.circle]);

  return <View pointerEvents="box-none" style={[StyleSheet.absoluteFill, { top, bottom: Math.max(bottom, keyboard) }]}
    onLayout={({ nativeEvent: { layout } }) => setFrame({ width: layout.width, height: layout.height })}>
    {ready && <Animated.View testID="glass-probe" {...pan.handlers}
      style={[styles.piece, size, { transform: offset.getTranslateTransform() }]}>
      <Glass variant="liquid" blur composerOptics composerCastShade blurTarget={blurTarget}
        radius={size.height / 2} intensity={8} sheen={false} elevated={false} fill={colors.liquidClearFill} style={StyleSheet.absoluteFill} />
      {!probe.circle && editing ? <TextInput autoFocus value={text} onChangeText={setText}
        accessibilityLabel="玻璃试写，不发送" returnKeyType="done" onBlur={() => setEditing(false)}
        onSubmitEditing={() => setEditing(false)} style={[styles.input, { color: colors.textPrimary }]} />
        : <Pressable accessibilityLabel={probe.circle ? '拖动圆形玻璃' : '拖动玻璃，轻点试写，不发送'}
          onPress={() => { if (!probe.circle) setEditing(true); }} style={styles.hit}>
          {!probe.circle && !!text && <Text numberOfLines={1} style={{ color: colors.textPrimary }}>{text}</Text>}
        </Pressable>}
    </Animated.View>}
  </View>;
}

/** A modal needs its own sample source, separate from the chat underneath. */
export function ProbeImage({ children }: { children: ReactNode }) {
  const target = useRef<ViewInstance>(null);
  if (!liveGlass) return <>{children}</>;
  return <View style={styles.fill}>
    <BlurTargetView ref={target} style={styles.fill}>{children}</BlurTargetView>
    <GlassProbe blurTarget={target} />
  </View>;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  piece: { position: 'absolute', top: 0, left: 0 },
  hit: { flex: 1, paddingHorizontal: 15, justifyContent: 'center' },
  input: { flex: 1, paddingHorizontal: 15, paddingVertical: 0, backgroundColor: 'transparent' },
});
