import { useEffect, useState } from 'react';
import { AccessibilityInfo, View } from 'react-native';
import Svg, { Rect } from 'react-native-svg';
import { callColors } from '../theme/tokens';
import { voiceMeterBars, voiceMeterMaxHeight, type createVoiceMeter } from './voice-meter';

const width = 92, height = voiceMeterMaxHeight + 4, stroke = 2.3;
const quiet = { heights: Array<number>(voiceMeterBars).fill(2), speaking: false };

export function MiBoCallWave({ meter, active }: { meter: ReturnType<typeof createVoiceMeter>; active: boolean }) {
  const [frame, setFrame] = useState(quiet);
  useEffect(() => {
    if (!active) { setFrame(quiet); return; }
    let raf = 0, previous = quiet, lastPaint = -Infinity, still = false, disposed = false;
    const updateMotion = (value: boolean) => {
      if (disposed || still === value) return;
      still = value;
      meter.reset();
      lastPaint = -Infinity;
    };
    const subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', updateMotion);
    void AccessibilityInfo.isReduceMotionEnabled().then(updateMotion, () => {});
    function paint(now: number) {
      if (now - lastPaint >= (still ? 160 : 24)) {
        lastPaint = now;
        const next = meter.frame(now, still);
        if (next.speaking !== previous.speaking || next.heights.some((value, index) => value !== previous.heights[index])) {
          setFrame(next);
          previous = next;
        }
      }
      raf = requestAnimationFrame(paint);
    }
    raf = requestAnimationFrame(paint);
    return () => { disposed = true; cancelAnimationFrame(raf); subscription.remove(); };
  }, [active, meter]);

  const shown = active ? frame : quiet;
  return <View pointerEvents="none" accessible={false} style={{ alignItems: 'center' }}>
    <Svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}>
      {shown.heights.map((bar, i) => <Rect key={i} width={stroke} rx={stroke/2} height={bar}
        x={i * (width - stroke) / (voiceMeterBars - 1)} y={(height - bar) / 2}
        fill={shown.speaking ? callColors.wave : callColors.idle} />)}
    </Svg>
  </View>;
}
