import { createContext, useState, type ReactNode } from 'react';
import { ScrollView, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { miboChatParagraph } from '../../theme/tokens';

export const MiBoBody = createContext(false);
export const visibleLines = 20;

type Frame = { height: number; width: number; y: number };
type Measurements = { body?: Frame; [index: number]: Frame; screen: number; scale: number };

// The cutoff stays anchored to the original 20 lines. Never let one extended
// viewport pull another block into the allowance.
export function messageLimit(base: number, markers: readonly number[] = [], frames?: Partial<Record<number, Frame>>) {
  for (const index of markers) {
    const block = frames?.[index];
    if (block && block.y < base && block.y + block.height > base) return block.y + block.height;
  }
  return base;
}

export function MessageWindow({ children, markers }: { children: ReactNode; markers?: number[] }) {
  const { fontScale, width } = useWindowDimensions();
  const base = Math.ceil(miboChatParagraph.lineHeight * fontScale * visibleLines);
  const [frame, setFrame] = useState<Measurements>();
  const measure = (part: 'body' | number) => ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    if (!markers?.length && !frame && layout.height <= base + 1) return;
    setFrame(old => {
      const prev = old?.[part];
      if (old?.screen === width && old.scale === fontScale && prev?.height === layout.height &&
          prev.width === layout.width && prev.y === layout.y) return old;
      return { ...old, screen: width, scale: fontScale, [part]: layout };
    });
  };
  const limit = messageLimit(base, markers, frame);
  const blocks = new Set(markers);
  const body = <View onLayout={measure('body')} style={{ flexShrink: 0 }}>
    {markers?.length && Array.isArray(children) ? children.map((child, index) => {
      if (!blocks.has(index)) return child;
      return <View key={'block-' + index} onLayout={measure(index)}>{child}</View>;
    }) : children}
  </View>;
  // Resolve the shrink-wrapped bubble width before mounting a vertical scroller.
  if (!frame?.body || frame.screen !== width || frame.scale !== fontScale ||
      frame.body.height <= limit + 1 || !frame.body.width) return body;
  return <ScrollView style={{ width: frame.body.width, maxWidth: '100%', maxHeight: limit, flexGrow: 0, flexShrink: 0 }}
    keyboardShouldPersistTaps="handled" nestedScrollEnabled={false} overScrollMode="never" bounces={false}
    showsVerticalScrollIndicator={false}>{body}</ScrollView>;
}
