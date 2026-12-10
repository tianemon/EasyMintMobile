/** Wire contract mirrored from EasyMint app/shared/mintbot-todo.ts. */
export type MiBoTodo = {
  id: string; text: string; completed: boolean; revision: number; createdAt: number; updatedAt: number;
};
export type MiBoTodoChange =
  | { action: 'create'; text: string }
  | { action: 'update'; id: string; revision: number; text: string }
  | { action: 'update'; id: string; revision: number; completed: boolean };
export type MiBoTodoRpc = <T>(method: string, args?: unknown[]) => Promise<T> | undefined;

export const MAX_MIBO_TODO_TEXT = 2000;

export function todoTextChange(value: string, original?: MiBoTodo): MiBoTodoChange | undefined {
  const text = value.trim();
  if (!text || text.length > MAX_MIBO_TODO_TEXT || original?.text === text) return;
  return original ? {action: 'update', id: original.id, revision: original.revision, text} : {action: 'create', text};
}

export function toggleTodo(todo: MiBoTodo): MiBoTodoChange {
  return {action: 'update', id: todo.id, revision: todo.revision, completed: !todo.completed};
}

export async function readTodos(rpc: MiBoTodoRpc): Promise<MiBoTodo[]> {
  const result = await rpc<MiBoTodo[]>('list-todos');
  if (!Array.isArray(result)) throw new Error('没有读到主机待办，请检查连接后重试。');
  return result;
}

export async function writeTodo(rpc: MiBoTodoRpc, change: MiBoTodoChange): Promise<MiBoTodo> {
  const result = await rpc<MiBoTodo>('mutate-todo', [change]);
  if (!result?.id || !Number.isSafeInteger(result.revision) ||
      (change.action === 'update' && (result.id !== change.id || result.revision < change.revision))) {
    throw new Error('未收到有效的保存回执。请先查看列表，再决定是否重试。');
  }
  return result;
}
