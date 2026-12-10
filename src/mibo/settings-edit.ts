import type { MiBoStatus, MintBotProfile, MintBotRoleSnapshot } from './types';

export const mayEditHostSettings = (status?: MiBoStatus, activeId?: string) =>
  !!activeId && status?.instanceId === activeId && status.access?.manage === true;

export const mayEditHostRole = (status?: MiBoStatus, activeId?: string) =>
  mayEditHostSettings(status, activeId) ||
  (!!activeId && status?.instanceId === activeId && status.access?.editRole === true);

export function identityEdit(original: MintBotProfile, name: string, style: MintBotProfile['style']) {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > 60) throw new Error('昵称请输入 1 至 60 个字符。');
  return { ...(trimmed !== original.name && { name: trimmed }), ...(style !== original.style && { preferences: { style } }) };
}

export function roleEdit(original: MintBotRoleSnapshot, personality: string, rules: string) {
  return { role: { personality, rules }, revision: original.revision };
}
