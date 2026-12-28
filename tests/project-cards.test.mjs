import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardCalls } from '../src/session/project-cards.ts';

test('a folded turn keeps the newest valid render_ui receipt, without treating text or failed calls as cards', () => {
  const ref = { state: 'stored', uiId: 'a', fallback: '可直接回复' };
  const tool = (revision, name = 'render_ui', state = 'done') => ({
    kind: 'tool',
    tool: { name, state, output: JSON.stringify({ ...ref, revision }) },
  });
  const items = [
    tool(1),
    tool(3),
    tool(2),
    tool(4, 'other'),
    tool(5, 'render_ui', 'error'),
    { kind: 'tool', tool: { name: 'render_ui', state: 'done', output: '{' } },
  ];
  assert.deepEqual(cardCalls({ pieces: [{ kind: 'process', items }] }), [{ ...ref, revision: 3 }]);
});
