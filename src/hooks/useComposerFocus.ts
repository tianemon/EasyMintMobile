import { useEffect, useRef } from 'react';
import { Keyboard, Platform, type TextInputInstance } from 'react-native';

/** Android can hide the IME without clearing the editor that will reopen it on resume. */
export function useComposerFocus() {
  const input = useRef<TextInputInstance>(null);
  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const subscription = Keyboard.addListener('keyboardDidHide', () => {
      const editor = input.current;
      if (editor?.isFocused()) editor.blur();
    });
    return () => subscription.remove();
  }, []);
  return input;
}
