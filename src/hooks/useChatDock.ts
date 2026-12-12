import { useCallback, useLayoutEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, View, type LayoutChangeEvent } from 'react-native';

// iOS 仍用系统 will 事件与原有 padding 动画。Android 的 did 事件没有动画时长，
// 以一份键盘位置同时更新视口和底栏间距，避免两套监听分两次提交布局。
const ios = Platform.OS === 'ios';
export const ChatViewport = ios ? KeyboardAvoidingView : View;

export function useChatDock(tabHeight: number) {
  const [keyboard, setKeyboard] = useState(() => Keyboard.metrics());
  const [viewportBottom, setViewportBottom] = useState<number>();
  const [floatingHeight, setFloatingHeight] = useState(0);
  useLayoutEffect(() => {
    const show = Keyboard.addListener(ios ? 'keyboardWillShow' : 'keyboardDidShow', event => setKeyboard(event.endCoordinates));
    const hide = Keyboard.addListener(ios ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboard(undefined));
    return () => { show.remove(); hide.remove(); };
  }, []);
  // App 的页面从屏幕顶部开始，根视口不因自身 padding 改变尺寸。系统已经 resize
  // 的部分不重复算，横竖屏或键盘面板切换时也不用第一次挂载时的窗口高度。
  const onViewportLayout = useCallback(({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    setViewportBottom(layout.y + layout.height);
  }, []);
  const overlap = keyboard && keyboard.height > 0
    ? viewportBottom === undefined ? keyboard.height : Math.max(0, viewportBottom - keyboard.screenY)
    : 0;
  const floaterBottom = ios ? (keyboard?.height ? 0 : tabHeight) : Math.max(0, tabHeight - overlap);
  const viewportProps = ios
    ? { behavior: 'padding' as const, style: { flex: 1 } }
    : { onLayout: onViewportLayout, style: { flex: 1, paddingBottom: overlap } };

  // 首次挂载在布局提交时量出整张卡，避免先按 0 留白再把消息推上去。
  // 后续引用、换行、附件、工具面板都由实际布局更新，输入单个字不重复测量。
  const ref = useCallback((view: View | null) => {
    if (view) setFloatingHeight(view.getBoundingClientRect().height);
  }, []);
  const onLayout = useCallback(({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    setFloatingHeight(layout.height);
  }, []);
  return { viewportProps, floaterBottom, floatingHeight, floatingProps: { ref, onLayout } };
}
