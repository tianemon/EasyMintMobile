import { createContext, useState, type ReactNode } from 'react';
import { ScrollView, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { miboChatParagraph } from '../../theme/tokens';

export const MiBoBody = createContext(false);
export const visibleLines = 20;

type Frame = { height: number; width: number; y: number };
type Measurements = { body?: Frame; first?: Frame; second?: Frame; screen: number; scale: number };

// Only the first block can extend the initial viewport. Stop before the next
// block instead of exposing a clipped strip of it. All parts stay mounted.
export function messageLimit(base: number, first?: Frame, second?: Frame) {
  if (!first || first.y >= base) return base;
  return Math.min(base + first.height, second?.y ?? Infinity);
}

export function MessageWindow({ children, markers }: { children: ReactNode; markers?: number[] }) {
  const { fontScale, width } = useWindowDimensions();
  const base = Math.ceil(miboChatParagraph.lineHeight * fontScale * visibleLines);
  const [frame, setFrame] = useState<Measurements>();
  const measure = (part: 'body' | 'first' | 'second') => ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    if (!markers?.length && !frame && layout.height <= base + 1) return;
    setFrame(old => {
      const prev = old?.[part];
      if (old?.screen === width && old.scale === fontScale && prev?.height === layout.height &&
          prev.width === layout.width && prev.y === layout.y) return old;
      return { ...old, screen: width, scale: fontScale, [part]: layout };
    });
  };
  const limit = messageLimit(base, frame?.first, frame?.second);
  const body = <View onLayout={measure('body')} style={{ flexShrink: 0 }}>
    {markers?.length && Array.isArray(children) ? children.map((child, index) => {
      if (index !== markers[0] && index !== markers[1]) return child;
      return <View key={'block-' + index} onLayout={measure(index === markers[0] ? 'first' : 'second')}>{child}</View>;
    }) : children}
  </View>;
  // Resolve the shrink-wrapped bubble width before mounting a vertical scroller.
  if (!frame?.body || frame.screen !== width || frame.scale !== fontScale ||
      frame.body.height <= limit + 1 || !frame.body.width) return body;
  return <ScrollView style={{ width: frame.body.width, maxWidth: '100%', maxHeight: limit, flexGrow: 0, flexShrink: 0 }}
    keyboardShouldPersistTaps="handled" nestedScrollEnabled={false} overScrollMode="never" bounces={false}
    showsVerticalScrollIndicator={false}>{body}</ScrollView>;
}
