import { createContext, useState, type ReactNode } from 'react';
import { ScrollView, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';
import { miboChatParagraph } from '../../theme/tokens';

export const MiBoBody = createContext(false);
export const visibleLines = 20;

/** Measure wrapped content before mounting a ScrollView. A shrink-wrapped
 * bubble needs a real width first, otherwise Android can lay out one glyph per row. */
export function MessageWindow({ children, gap = 0 }: { children: ReactNode; gap?: number }) {
  const { fontScale, width } = useWindowDimensions();
  const limit = Math.ceil(miboChatParagraph.lineHeight * fontScale * visibleLines);
  const [frame, setFrame] = useState<{ width: number; screen: number; scale: number } | null>(null);
  const active = frame && frame.screen === width && frame.scale === fontScale;
  const measure = ({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    if (layout.height > limit + 1 && layout.width > 0) {
      if (!active) setFrame({ width: layout.width, screen: width, scale: fontScale });
    } else if (frame) setFrame(null);
  };
  const body = <View onLayout={measure} style={{ gap, flexShrink: 0 }}><MiBoBody.Provider value>{children}</MiBoBody.Provider></View>;
  if (!active) return body;
  return <ScrollView style={{ width: frame.width, maxWidth: '100%', maxHeight: limit, flexGrow: 0, flexShrink: 0 }}
    keyboardShouldPersistTaps="handled" nestedScrollEnabled={false} overScrollMode="never" bounces={false}
    showsVerticalScrollIndicator={false}>{body}</ScrollView>;
}
