// The chat lists are inverted, so offset zero is the newest message.
export const CHAT_AUTO_FOLLOW_THRESHOLD = 72;

export function isAwayFromChatBottom(offsetY: number): boolean {
  return offsetY > CHAT_AUTO_FOLLOW_THRESHOLD;
}

// Android 在补偿可见行的位置之后才会动画回到零；输入框长高时会先跳再回弹。
// 只有离开跟随区才需要固定可见行，其余时候让倒置列表自然贴底。
const readingAnchor = { minIndexForVisible: 0 };
export const chatHistoryAnchor = (readingHistory: boolean) => readingHistory ? readingAnchor : undefined;

export type ChatScrollActions = { scrollToBottom: () => void };
