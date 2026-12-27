type Action = { text: string; style?: 'cancel' | 'destructive'; onPress?: () => void };
type Dialog = { id: number; title: string; message?: string; actions: readonly Action[]; connection: boolean };
const pending: Dialog[] = [];
const listeners = new Set<() => void>();
let sequence = 0;

export const currentDialog = () => pending[0];
export function subscribeDialogs(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function notify() {
  for (const listener of listeners) listener();
}

export function showDialog(title: string, message?: string, actions?: readonly Action[]) {
  const connection = title === 'EasyMint' && !!message &&
    /^(电脑尚未连接|无法连接 |无法连接电脑|与电脑的连接已中断|连接认证超时)/.test(message);
  if (connection) {
    title = '暂时无法连接电脑';
    message = '请确认电脑上的 EasyMint 已打开，手机和电脑在同一局域网。\n\n' + message;
  }
  // 只合并没有回调的重复通知，不合并两个独立的确认请求。
  if (!actions && pending.some(item => item.title === title && item.message === message && item.actions.length === 1 && !item.actions[0].onPress)) return;
  pending.push({ id: ++sequence, title, message, connection,
    actions: actions?.length ? actions : [{ text: '知道了' }] });
  if (pending.length === 1) notify();
}

export function closeDialog(id: number, action?: number) {
  const dialog = currentDialog();
  if (!dialog || dialog.id !== id) return;
  pending.shift();
  notify();
  if (action !== undefined) dialog.actions[action]?.onPress?.();
}
