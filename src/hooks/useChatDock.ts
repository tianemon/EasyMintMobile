import type { ComponentType, ReactNode } from 'react';
import { createElement, useCallback, useLayoutEffect, useState } from 'react';
import { Keyboard, KeyboardAvoidingView, Platform, View, type ViewInstance, type ViewProps, type KeyboardAvoidingViewProps, type LayoutChangeEvent } from 'react-native';

import { requireNativeViewManager, requireOptionalNativeModule } from 'expo-modules-core';

const ios = Platform.OS === 'ios';
const useNativeInsets = Platform.OS === 'android' && Number(Platform.Version) >= 30 &&
  requireOptionalNativeModule<{ supportsChatImeDock?: boolean }>('MintLens')?.supportsChatImeDock;
const NativeDock = useNativeInsets
  ? requireNativeViewManager<ViewProps & { tabInset?: number }>('MintLens', 'ChatImeDock')
  : null;
type ChatViewportProps = ViewProps & { tabInset?: number; behavior?: KeyboardAvoidingViewProps['behavior'] };
export const ChatViewport: ComponentType<ChatViewportProps> = ios ? KeyboardAvoidingView : NativeDock ?? View;

// Only these two planes move with the IME; backdrops, headers and the tab bar stay stationary.
export function chatImePlane(layer: 'transcript' | 'dock', children: ReactNode): ReactNode {
  if (!NativeDock) return children;
  return createElement(View, layer === 'transcript'
    ? { testID: 'chat-ime-transcript', collapsable: false, style: { flex: 1 } }
    : { testID: 'chat-ime-dock', collapsable: false, pointerEvents: 'box-none', style: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 } },
  children);
}

export function useChatDock(tabHeight: number) {
  const [keyboard, setKeyboard] = useState(() => NativeDock ? undefined : Keyboard.metrics());
  const [viewportBottom, setViewportBottom] = useState<number>();
  const [floatingHeight, setFloatingHeight] = useState(0);
  useLayoutEffect(() => {
    if (NativeDock) return;
    // 离屏期间不会收到键盘事件，恢复 Activity 时按当前键盘位置重新对齐。
    setKeyboard(Keyboard.metrics());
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
    : NativeDock ? { tabInset: tabHeight, style: { flex: 1 } }
    : { onLayout: onViewportLayout, style: { flex: 1, paddingBottom: overlap } };

  // 首次挂载在布局提交时量出整张卡，避免先按 0 留白再把消息推上去。
  // 后续引用、换行、附件、工具面板都由实际布局更新，输入单个字不重复测量。
  const ref = useCallback((view: ViewInstance | null) => {
    if (view) setFloatingHeight(view.getBoundingClientRect().height);
  }, []);
  const onLayout = useCallback(({ nativeEvent: { layout } }: LayoutChangeEvent) => {
    setFloatingHeight(layout.height);
  }, []);
  return { viewportProps, floaterBottom, floatingHeight, floatingProps: { ref, onLayout } };
}
