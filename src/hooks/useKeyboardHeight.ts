import { useEffect, useState } from 'react';
import { Keyboard, Platform } from 'react-native';

/**
 * 键盘占用的高度（收起时为 0）。
 *
 * Android 用 `keyboardDidShow`（配合 `adjustResize`，此时窗口不一定真的 resize，见 edge-to-edge）；
 * iOS 用 `keyboardWillChangeFrame`，能在动画开始时就拿到最终高度。
 */
export function useKeyboardHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const showEvent = Platform.OS === 'ios' ? 'keyboardWillChangeFrame' : 'keyboardDidShow';
    const hideEvent = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
    const show = Keyboard.addListener(showEvent, (event) => setHeight(event.endCoordinates?.height ?? 0));
    const hide = Keyboard.addListener(hideEvent, () => setHeight(0));
    return () => { show.remove(); hide.remove(); };
  }, []);
  return height;
}
