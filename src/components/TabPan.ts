import { useMemo, useRef } from 'react';
import { Animated, PanResponder } from 'react-native';

export function tabSlideOffset(centers: readonly number[], index: number): number {
  const left = Math.max(0, Math.min(centers.length - 1, Math.floor(index)));
  return centers[left] + ((centers[left + 1] ?? centers[left]) - centers[left]) * (index - left);
}

export function tabSlideIndex(centers: readonly number[], x: number): number {
  if (x <= centers[0]) return 0;
  for (let i = 1; i < centers.length; i++) {
    if (x < centers[i]) return i - 1 + (x - centers[i - 1]) / (centers[i] - centers[i - 1]);
  }
  return centers.length - 1;
}

type TabPanOptions = {
  centers: readonly number[];
  selected: number;
  onSelect: (index: number) => void;
  onSettle: (index: number) => void;
  onStart?: () => void;
};
type Drag = { anchor: number; dx: number; ready: boolean };

/** A controlled selection: horizontal drags preview a fractional tab, release commits just once. */
export function useTabPan(position: Animated.Value, options: TabPanOptions) {
  const drag = useRef<Drag | null>(null);
  const latest = useRef(options);
  latest.current = options;
  const responder = useMemo(() => PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, { dx, dy, numberActiveTouches }) =>
      latest.current.centers.length > 1 && numberActiveTouches === 1 && Math.abs(dx) > 5 && Math.abs(dx) > Math.abs(dy),
    onPanResponderGrant: () => {
      const { centers, selected, onStart } = latest.current;
      if (centers.length < 2) return;
      const session: Drag = { anchor: centers[selected], dx: 0, ready: false };
      drag.current = session;
      onStart?.();
      position.stopAnimation(index => {
        if (drag.current !== session) return;
        session.anchor = tabSlideOffset(latest.current.centers, index);
        session.ready = true;
        position.setValue(tabSlideIndex(latest.current.centers, session.anchor + session.dx));
      });
    },
    onPanResponderMove: (_, { dx }) => {
      const session = drag.current;
      if (!session) return;
      session.dx = dx;
      if (session.ready) position.setValue(tabSlideIndex(latest.current.centers, session.anchor + dx));
    },
    onPanResponderRelease: (_, { dx }) => {
      const session = drag.current;
      if (!session) return;
      drag.current = null;
      const { centers, selected, onSelect, onSettle } = latest.current;
      const target = Math.round(tabSlideIndex(centers, session.anchor + dx));
      if (target === selected) onSettle(selected);
      else onSelect(target);
    },
    onPanResponderTerminate: () => {
      if (!drag.current) return;
      drag.current = null;
      latest.current.onSettle(latest.current.selected);
    },
  }), [position]);
  return { drag, panHandlers: responder.panHandlers };
}
