import { ContentEdgeMask } from '../components/ContentEdgeMask';
import { useMemo, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, StyleSheet, View } from 'react-native';
import { BlurTargetView } from 'expo-blur';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { AmbientBackground } from '../components/AmbientBackground';
import { AskCard } from '../components/AskCard';
import { BackgroundPills } from '../components/BackgroundPills';
import { Composer } from '../components/Composer';
import type { ComposerProps } from '../components/Composer';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { FloatingHeader, HEADER_HEIGHT } from '../components/Header';
import { MessageList } from '../components/MessageList';
import type { BackgroundAgent, BackgroundShell, PendingAsk } from '../protocol/types';
import type { DisplayMessage } from '../session/messages';
import { makeCommonStyles } from '../theme/commonStyles';
import { tabBarHeight } from '../theme/layout';
import { useKeyboardHeight } from '../hooks/useKeyboardHeight';
import { MistNeutralScope, useThemedStyles } from '../theme/theme-context';
import type { AskAnswer, ConnectionStatus } from '../types';

type ChatScreenProps = {
  title: string;
  connection: ConnectionStatus;
  /** 消息流，最新在前（与 MessageList 的 inverted 顺序一致） */
  messages: DisplayMessage[];
  pendingAsk: PendingAsk | null;
  onAnswerSubmit: (answers: AskAnswer[] | null) => void;
  backgroundShells: BackgroundShell[];
  backgroundAgents: BackgroundAgent[];
  running: boolean;
  mintStatus: string;
  /** 状态行图标：工具进行中是该工具的图标，其余为空（用模型图标） */
  mintIcon: string;
  composer: ComposerProps;
  /** 点后台命令 → 打开输出查看页（PC ShellBar 同款） */
  onOpenShellOutput: (shell: BackgroundShell) => void;
  /** 停止单个后台命令 */
  onStopShell: (shellId: string) => void;
  /** 停止单个子 Agent */
  onStopAgent: (delegationId: string, taskIndex: number) => void;
  bottomInset?: number;
  onOpenSettings?: () => void;
  onBack: () => void;
};

/** 聊天页：标题栏 + 消息流（尾部含提问卡与状态行）+ 后台任务条 + 输入卡 */
export function ChatScreen(props: ChatScreenProps) {
  return <MistNeutralScope><ChatScreenBody {...props} /></MistNeutralScope>;
}

function ChatScreenBody(props: ChatScreenProps) {
  const commonStyles = useThemedStyles(makeCommonStyles);
  const insets = useSafeAreaInsets();
  const keyboardHeight = useKeyboardHeight();
  // 键盘收起时让开底栏；弹起时 Android 的 KAV 已收缩内容，iOS 的浮层要自己抬
  // 两平台都取 0：KAV 已把内容收缩到键盘上方，再抬一次会多出一个键盘高
  const floaterBottom = keyboardHeight > 0 ? 0 : props.bottomInset ?? tabBarHeight;
  // 输入卡的玻璃要模糊「卡片背后的消息」，Android 必须显式给 BlurView 一个目标视图
  const blurTarget = useRef<View>(null);
  // 输入卡是浮在消息列表上方的：量出它的实际高度，给列表留出等量的底部内边距
  const [floatingHeight, setFloatingHeight] = useState(0);
  // 缓存尾部元素：MessageList 是 memo，tail 每次都是新元素会让它恒不命中（输入框打字也会穿透到列表）
  const tail = useMemo(() => (
    // key=requestId：同一时刻可能有多条挂起请求排队，前一条答完后组件若被复用（无 key），
    // 后一条会继承前一条的本地 state（已置 true 的 submitting 让按钮永久点不动、编辑中的正文串到下一条）。
    // 桌面端 ChatPanel.tsx:3052 用同一个 key 防这件事
    !!props.pendingAsk
      ? <AskCard key={props.pendingAsk.requestId} ask={props.pendingAsk} onSubmit={props.onAnswerSubmit} />
      : null
  ), [props.pendingAsk, props.onAnswerSubmit]);
  return <KeyboardAvoidingView style={commonStyles.fill} behavior={Platform.OS === 'ios' ? 'padding' : 'height'} keyboardVerticalOffset={0}>
    {/* 消息区渲染异常时保留错误提示，避免整页空白；提问卡与状态行交给列表尾部——
        桌面端同样把它们放在滚动区里（ChatPanel.tsx:3046-3057），跟着消息走，不固定在输入卡上方 */}
    <View style={commonStyles.fill}>
      {/* 列表铺满整页（一直延伸到输入卡下面），玻璃才有内容可透过 */}
      <BlurTargetView ref={blurTarget} style={[StyleSheet.absoluteFill, styles.blurTarget]}>
        {/* iOS captures the real backdrop itself: keep only the full-window background in App.
            A second gradient here would resize with KeyboardAvoidingView and expose a seam. */}
        {Platform.OS === 'android' && <AmbientBackground style={{ bottom: -insets.bottom }} />}
        <ContentEdgeMask topInset={insets.top + HEADER_HEIGHT} bottomInset={floaterBottom}>
          <ErrorBoundary label="消息区渲染出错"><MessageList messages={props.messages} running={props.running}
            askId={props.pendingAsk?.requestId} tail={tail} bottomInset={floatingHeight + floaterBottom} topInset={HEADER_HEIGHT + insets.top}
            // 状态文案只在运行中给；具体渲不渲染由 MessageList 判断（有 live 过程时由回合行承担）
            statusText={props.running ? props.mintStatus : ''} statusIcon={props.mintIcon} /></ErrorBoundary>
        </ContentEdgeMask>
      </BlurTargetView>
      <FloatingHeader chatTint topInset={insets.top} blurTarget={blurTarget} title={props.title}
        onBack={props.onBack} onOpenSettings={props.onOpenSettings} />
      <View style={[styles.floating, { bottom: floaterBottom }]} pointerEvents="box-none"
        onLayout={(event) => setFloatingHeight(event.nativeEvent.layout.height)}>
        <BackgroundPills shells={props.backgroundShells} agents={props.backgroundAgents}
          onOpenShellOutput={props.onOpenShellOutput} onStopShell={props.onStopShell} onStopAgent={props.onStopAgent} />
        <Composer {...props.composer} blurTarget={blurTarget} />
      </View>
    </View>
  </KeyboardAvoidingView>;
}

const styles = StyleSheet.create({
  /**
   * 模糊目标要裁到自己的边界：里面那份环境底是**外扩**铺设的（为了对齐窗口坐标，
   * 上边探出标题栏、下边探出安全区），不裁的话它会盖到标题栏上。
   */
  blurTarget: { overflow: 'hidden' },
  // 浮层只按内容占位，空白处（卡片两侧）让触摸穿透到列表
  // bottom 由 floaterBottom 动态给
  floating: { position: 'absolute', left: 0, right: 0 },
});
