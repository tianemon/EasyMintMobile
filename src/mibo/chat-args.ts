import type { MintBotChatMessage, MintBotView } from './types';

/**
 * 主机 `/chat` 的调用形状（桌面端 `app/shared/mibo-runtime.ts` 的 `miboRequest`）：
 * `args` **最多两项**，且 `send` 的 `args[0]` 必须是一条记录（`mibo-host.ts` 用 `z.record` 解析它，
 * 再把 `source` 剥掉交给 `mintbot:send`）。
 *
 * 之前这里传的是 `[text, undefined, undefined, undefined, boundary]`——五项直接被 `.max(2)` 拒掉，
 * 消息一条也发不出去。形状收在这里单点定义，改协议时只有这一处要动。
 */
export function sendArgs(
  view: Pick<MintBotView, 'generation' | 'sequence'>,
  text: string,
  options: { replyToRef?: string; replyToNotice?: string; attachmentIds?: string[]; requestId?: string } = {},
): [Record<string, unknown>] {
  const boundary: Record<string, unknown> = { generation: view.generation, sequence: view.sequence };
  // 引用某条回报：主机只认它自己账本里、且 sequence 不晚于本次 cutoff 的那条
  if (options.replyToRef) boundary.replyToRef = options.replyToRef;
  else if (options.replyToNotice) boundary.replyToNotice = options.replyToNotice;
  const payload: Record<string, unknown> = { text: text.trim(), boundary };
  // 草稿附件跟着这条消息一起走；空数组不要传（主机按 uuid 数组校验，传空数组也没意义）
  if (options.attachmentIds?.length) payload.attachmentIds = options.attachmentIds;
  // 手机自己生成 requestId：主机用它做幂等，也用它与乐观占位对账；送达不等于已读
  if (options.requestId) payload.requestId = options.requestId;
  return [payload];
}

/**
 * 主机 `timeline.page` 返回**旧 → 新**（桌面窗口按这个顺序从上往下渲染）；
 * 手机端列表是 inverted（`data[0]` 落在视觉底部），所以要先翻成新 → 旧。
 */
export function newestFirst<T>(messages: readonly T[]): T[] {
  return [...messages].reverse();
}


export const READ_RECEIPT_MS = 1_000;
export function hasReadReceipt(message: MintBotChatMessage, candidates: ReadonlySet<string>): boolean {
  return message.role === 'user' && !message.ref.startsWith('pending:') && message.read === true
    && !!message.requestId && candidates.has(message.requestId);
}

/** Restore the rejected message without losing text entered while it was sending. */
export function restoreMiBoDraft(current: string, sent: string): string {
  if (!sent.trim()) return current;
  return current ? sent + '\n' + current : sent;
}
