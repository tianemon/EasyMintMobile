import test from 'node:test';
import assert from 'node:assert/strict';
import { reactionEmojiData } from '../src/mibo/reaction-emoji-data.ts';

test('full reaction catalog stays categorized and matches the host single-emoji contract', () => {
  const groups = Object.values(reactionEmojiData);
  assert.equal(groups.length, 9);
  const entries = groups.flat();
  assert.equal(entries.length, 3781);
  const glyphs = new Set(entries.map(([glyph]) => glyph));
  assert.equal(glyphs.size, entries.length);
  const hostPattern = new RegExp('^\\p{RGI_Emoji}$', 'v');
  for (const [glyph, name] of entries) {
    assert.ok(name && glyph.length <= 32 && hostPattern.test(glyph), glyph);
  }
  for (const glyph of ['❤️','👍','👎','‼️','😂','✅','👀','🔥','👩‍💻','👍🏽','🇨🇳','7️⃣']) {
    assert.ok(glyphs.has(glyph), glyph);
  }
});
