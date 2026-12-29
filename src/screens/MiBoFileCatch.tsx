import type { Character } from '../mibo/portrait';
import { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, AppState, Easing, StyleSheet, View, type ViewInstance } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { catchMotion, landingBox, type Box, type WatchThrows, type fileTargets } from '../mibo/pet-throw';
import { Text } from '../components/Typography';
import { useTheme } from '../theme/theme-context';
import type { PreparedPet, PlayMobilePet } from '../mibo/mobile-pet';
import { canRenderPet, MiBoActor } from '../components/MiBoActor';
import { fileThrowArt, radius } from '../theme/tokens';

type Gesture = { key:number; score:PreparedPet; start:()=>void; finish:()=>void };
type TargetMap = ReturnType<typeof fileTargets<ViewInstance>>;
type Flight = { key: number; stage: Box; card: Box; node: ViewInstance; fileId: string; playing: () => void; finish: () => void };
type Props = {
  character?: Character;
  watchThrows: WatchThrows; working?:boolean; targets: TargetMap; topInset: number; bottomInset: number;
};

function measure(node: ViewInstance, done: (box: Box) => void) {
  node.measureInWindow((x, y, width, height) => done({ x, y, width, height }));
}

export function MiBoFileCatch({ character, watchThrows, working, targets, topInset, bottomInset }: Props) {
  const root = useRef<ViewInstance>(null);
  const [flight, setFlight] = useState<Flight>();
  const [gesture, setGesture] = useState<Gesture>();
  const serial = useRef(0);
  useEffect(() => {
    setGesture(undefined);
    setFlight(undefined);
    let mounted = true;
    let active = AppState.currentState === 'active';
    let focused = true;
    let reduced = true;
    let motionPreferenceChanged = false;
    let stop: (() => void) | undefined;
    let pending: object | undefined;
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const cancel = () => {
      if (!pending) return;
      clearTimeout(timeout);
      pending = undefined;
      if (mounted) setFlight(undefined);
    };
    let current: Gesture | undefined;
    const play: PlayMobilePet = score => new Promise(resolve => {
      if (!mounted || !active || !focused || reduced || pending || current || AppState.currentState !== 'active')
        return resolve(false);
      const key = ++serial.current;
      let started = false;
      const finish = () => {
        if (current?.key !== key) return;
        clearTimeout(timer);
        current = undefined;
        if (mounted) setGesture(undefined);
        if (!started) resolve(false);
      };
      let timer = setTimeout(finish, 2700);
      const start = () => {
        if (current?.key !== key || started) return;
        started = true;
        clearTimeout(timer);
        timer = setTimeout(finish, score.length + 900);
        resolve(true);
      };
      setGesture(current = {key, score, start, finish});
    });
    const receive = (fileId: string) => {
      const candidates = targets.candidates(fileId);
      const plane = root.current;
      if (!mounted || !active || !focused || reduced || !candidates.length || !plane || pending || AppState.currentState !== 'active') return;
      const token = pending = {};
      const finish = () => { if (pending === token) cancel(); };
      // An Android view may disappear before the native measure callback arrives. Never queue for later.
      timeout = setTimeout(finish, 240);
      measure(plane, stage => {
        if (pending !== token) return;
        let remaining = candidates.length;
        let found = false;
        for (const node of candidates) measure(node, bounds => {
          if (pending !== token || found) return;
          remaining--;
          const card = landingBox(stage, bounds);
          if (!card || !targets.has(fileId, node) || root.current !== plane) {
            if (!remaining) finish();
            return;
          }
          found = true;
          current?.finish(); // A verified visible file always takes priority.
          clearTimeout(timeout);
          // Cold WebView/GLB preparation is bounded. A missed visual cue never affects delivery.
          timeout = setTimeout(finish, 2700);
          const playing = () => {
            if (pending !== token) return;
            clearTimeout(timeout);
            timeout = setTimeout(finish, 1900);
          };
          setFlight({ key: ++serial.current, stage, card, fileId, node, playing, finish });
        });
      });
    };
    const sync = () => {
      if (mounted && active && focused && !reduced) stop ??= watchThrows(receive, canRenderPet ? play : undefined);
      else { stop?.(); stop = undefined; cancel(); current?.finish(); }
    };
    const unwatch = targets.watch(cancel);
    const listeners = [
      AppState.addEventListener('change', state => { active = state === 'active'; sync(); }),
      AppState.addEventListener('blur', () => { focused = false; sync(); }),
      AppState.addEventListener('focus', () => { focused = true; sync(); }),
      AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
        motionPreferenceChanged = true;
        reduced = value;
        sync();
      }),
    ];
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (mounted && !motionPreferenceChanged) { reduced = value; sync(); }
    }).catch(() => {});
    return () => {
      mounted = false;
      listeners.forEach(l => l.remove());
      unwatch();
      sync();
    };
  }, [watchThrows, targets]);
  // If virtualization replaces the cell or Markdown reflows above it, drop the overlay instead of
  // showing a paper flying to an empty spot. No per-frame JS animation or tracking while idle.
  useEffect(() => {
    if (!flight) return;
    const timer = setInterval(() => {
      if (!targets.has(flight.fileId, flight.node)) { flight.finish(); return; }
      measure(flight.node, box => {
        const card = landingBox(flight.stage, box);
        if (!card || Math.abs(card.x - flight.card.x) > 1 || Math.abs(card.y - flight.card.y) > 1 ||
          card.width !== flight.card.width || card.height !== flight.card.height) flight.finish();
      });
    }, 100);
    return () => clearInterval(timer);
  }, [flight, targets]);

  return <View ref={root} collapsable={false} pointerEvents="none" accessibilityElementsHidden
    importantForAccessibility="no-hide-descendants" onLayout={targets.moved}
    style={[styles.stage, { top: topInset, bottom: bottomInset }]}>
    {!flight && gesture && <GestureScene character={character} key={gesture.key} gesture={gesture} working={!!working} />}
    {flight && <CatchScene character={character} key={flight.key} flight={flight} />}
  </View>;
}

function GestureScene({gesture, working, character}: { character?:Character; gesture:Gesture; working:boolean }) {
  const {colors} = useTheme();
  const [started, setStarted] = useState(false);
  const [resting, setResting] = useState(false);
  const {length, steps, bubble} = gesture.score;
  useEffect(() => {
    if (!started) return;
    const timer = setTimeout(() => setResting(true), length);
    return () => clearTimeout(timer);
  }, [started, length]);
  return <View style={styles.free}>
    {started && !!bubble && <Text numberOfLines={3} style={[styles.bubble, {
      color:colors.sheetText, backgroundColor:colors.sheetBg,
    }]}>{bubble}</Text>}
    <View style={styles.actor}>
      <MiBoActor character={character} cue={resting ? working ? 'working' : 'idle' : `score:${JSON.stringify({length, steps})}`}
        onPlaying={() => { gesture.start(); setStarted(true); }} onUnavailable={gesture.finish} />
    </View>
  </View>;
}

function CatchScene({ flight, character }: { character?:Character; flight: Flight }) {
  const progress = useRef(new Animated.Value(0)).current;
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const movement = Animated.timing(progress, {
      toValue: 1, duration: 1360, easing: Easing.linear, useNativeDriver: true, isInteraction: false,
    });
    movement.start(({ finished }) => { if (finished) flight.finish(); });
    return () => movement.stop();
  }, [ready, progress, flight]);

  const { stage, card } = flight;
  const motion = catchMotion(stage, card);
  const curve = (outputRange: number[], inputRange = motion.times) =>
    progress.interpolate({ inputRange, outputRange, extrapolate: 'clamp' });
  const paperAngle = progress.interpolate({ inputRange: motion.times, outputRange: motion.angle.map(v => v + 'deg') });
  return <>
    <Animated.View style={[styles.halo, { left: card.x, top: card.y, width: card.width, height: card.height,
      opacity: curve([0, 0, .86, 0], [0, .76, .84, 1]),
      transform: [{ scale: curve([1, 1, 1.05, 1], [0, .78, .87, 1]) }] }]} />
    <Animated.View style={[styles.character, {
      opacity: curve([0, 1, 1, 0], [0, .10, .84, 1]),
      transform: [{ translateX: curve(motion.bodyX) }, { translateY: curve(motion.bodyY) }, { scale: curve(motion.bodyScale) }],
    }]}>
      <MiBoActor character={character} cue="catch" onPlaying={() => { flight.playing(); setReady(true); }} onUnavailable={flight.finish} />
    </Animated.View>
    <Animated.View style={[styles.paper, { transform: [
      { translateX: curve(motion.paperX) }, { translateY: curve(motion.paperY) },
      { rotate: paperAngle }, { scale: curve(motion.paperScale) },
    ] }]}>
      <Svg width={40} height={48} viewBox="0 0 40 48" fill="none" stroke={fileThrowArt.ink}
        strokeWidth={2} strokeLinejoin="round" strokeLinecap="round">
        <Path d="M9 1H26L39 14V39Q39 47 31 47H9Q1 47 1 39V9Q1 1 9 1Z" fill={fileThrowArt.paper} />
        <Path d="M26 1V10Q26 14 30 14H39Z" fill={fileThrowArt.fold} />
        <Path d="M10 23H30M10 29H26M10 35H20" />
      </Svg>
      <Animated.View style={[styles.spark, {
        opacity: curve([0, 0, 1, 0, 0, 1, 0], [0, .27, .33, .47, .68, .77, .85]),
        transform: [{ scale: curve([0, 0, 1.25, 1.75, 0, 1.45, 1.7], [0, .27, .33, .47, .68, .77, .85]) }],
      }]}>
        <Svg width={76} height={72} viewBox="0 0 76 72">
          <Path fill={fileThrowArt.star} d="M11 7Q12 16 19 17Q12 18 11 27Q10 18 3 17Q10 16 11 7ZM64 45Q65 52 71 53Q65 54 64 61Q63 54 57 53Q63 52 64 45Z" />
        </Svg>
      </Animated.View>
    </Animated.View>
  </>;
}

const styles = StyleSheet.create({
  stage: { position: 'absolute', left: 0, right: 0, overflow: 'hidden' },
  free: { position:'absolute', right:8, bottom:6, alignItems:'flex-end', maxWidth:'72%' },
  actor: { width:120, height:130 },
  bubble: { paddingHorizontal:12, paddingVertical:8, borderRadius:radius.lg, fontSize:14, lineHeight:19 },
  halo: { position: 'absolute', borderRadius: radius.lg,
    backgroundColor: fileThrowArt.glow },
  character: { position: 'absolute', left: -48, top: -52, width: 96, height: 104, overflow: 'hidden' },
  paper: { position: 'absolute', left: -20, top: -24, width: 40, height: 48, borderRadius: radius.lg,
    backgroundColor: fileThrowArt.glow, shadowColor: fileThrowArt.ink, shadowRadius: 7, shadowOpacity: .32, elevation: 4 },
  spark: { position: 'absolute', left: -18, top: -12 },
});
