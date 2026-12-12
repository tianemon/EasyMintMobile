import assert from 'node:assert/strict';
import test from 'node:test';
import { CHAT_AUTO_FOLLOW_THRESHOLD, isAwayFromChatBottom } from '../src/session/chat-scroll.ts';

test('inverted project and MiBo lists reveal jump-to-bottom only after leaving the follow zone', () => {
  for (const offset of [-12, 0, 40, CHAT_AUTO_FOLLOW_THRESHOLD]) assert.equal(isAwayFromChatBottom(offset), false);
  assert.equal(isAwayFromChatBottom(CHAT_AUTO_FOLLOW_THRESHOLD + 1), true);
});

test('the shared jump chevron uses the opposite theme MiBo reply bubble, not the usual text color', async () => {
  const { readFileSync } = await import('node:fs');
  const s = readFileSync(new URL('../src/components/ChatJumpButton.tsx', import.meta.url), 'utf8');
  assert.match(s, /effectiveMode === 'dark' \? lightColors : darkColors\).miboReplyBubbleBg/);
  assert.match(s, /direction="down" color=\{arrowColor\}/);
});
