import { createContext, forwardRef, useContext, type ReactNode } from 'react';
import { Platform, StyleSheet, Text as NativeText, TextInput as NativeTextInput, type TextInstance, type TextInputInstance, type TextInputProps, type TextProps, type TextStyle } from 'react-native';
import { useFonts } from 'expo-font';
import { useTheme } from '../theme/theme-context';

const regular = 'EasyMintRound-Regular';
const bold = 'EasyMintRound-Bold';
const assets = {
  [regular]: require('../../assets/fonts/EasyMintRound-Regular.ttf'),
  [bold]: require('../../assets/fonts/EasyMintRound-Bold.ttf'),
};
const FontAvailable = createContext(false);
const InsideText = createContext(false);

/** Use the bundled font on the first visible frame, or fall back if font loading fails. */
export function MobileTypography({ children }: { children: ReactNode }) {
  const [loaded, error] = useFonts(assets);
  return loaded || error ? <FontAvailable.Provider value={loaded}>{children}</FontAvailable.Provider> : null;
}

function faceFor(weight: TextStyle['fontWeight']): TextStyle {
  return { fontFamily: weight === 'bold' || Number(weight) >= 600 ? bold : regular, fontWeight: 'normal' };
}

export type Text = TextInstance;
export const Text = forwardRef<TextInstance, TextProps>(function AppText({ style, children, ...props }, ref) {
  const loaded = useContext(FontAvailable);
  const nested = useContext(InsideText);
  const flat = StyleSheet.flatten(style);
  // Preserve explicitly monospace text, isolated emoji/icons and inherited inline spans.
  const symbolOnly = typeof children === 'string' && !/[\p{L}\p{N}]/u.test(children);
  const face = loaded && !flat?.fontFamily && !symbolOnly && (!nested || flat?.fontWeight)
    ? faceFor(flat?.fontWeight) : undefined;
  const node = <NativeText {...props} ref={ref} style={face ? [style, face] : style}>{children}</NativeText>;
  return nested ? node : <InsideText.Provider value>{node}</InsideText.Provider>;
});

export type TextInput = TextInputInstance;
export const TextInput = forwardRef<TextInputInstance, TextInputProps>(function AppTextInput({ style, ...props }, ref) {
  const loaded = useContext(FontAvailable);
  const flat = StyleSheet.flatten(style);
  const face = loaded && !flat?.fontFamily && !props.secureTextEntry ? faceFor(flat?.fontWeight) : undefined;
  const { colors } = useTheme();
  // Android 默认用同一强调色绘制选区和光标，分开指定才能让文字和插入点都清楚。
  const selection = Platform.OS === 'android' ? {
    selectionColor: colors.textSelection,
    cursorColor: colors.textPrimary,
    selectionHandleColor: colors.textSecondary,
  } : undefined;
  return <NativeTextInput underlineColorAndroid="transparent" {...selection} {...props} ref={ref} style={face ? [style, face] : style} />;
});
