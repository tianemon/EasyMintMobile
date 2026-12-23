import { fromByteArray } from 'base64-js';

// Match EasyMint's paste threshold in Unicode code points. React Native
// provides the whole edited value, so only extract the inserted span.
export function longPaste(before: string, after: string) {
  if (after.length < 5000) return;
  let start = 0;
  while (start < before.length && before[start] === after[start]) start++;
  let a = before.length, b = after.length;
  while (a > start && b > start && before[a - 1] === after[b - 1]) { a--; b--; }
  if (b - start < 5000) return;
  // Common prefix/suffix comparisons must not split a surrogate pair.
  if (start && /[\uDC00-\uDFFF]/.test(after[start] ?? '')) start--;
  if (b < after.length && /[\uDC00-\uDFFF]/.test(after[b] ?? '')) { a++; b++; }
  const text = after.slice(start, b);
  let count = 0;
  for (const _ of text) {
    if (++count === 5000) {
      const bytes = new TextEncoder().encode(text);
      if (bytes.length > 8 * 1024 * 1024) return;
      return {
        remaining: before.slice(0, start) + before.slice(a),
        file: { name: 'pasted-text.txt', type: 'text/plain', data: fromByteArray(bytes), kind: 'file' as const, pastedText: true as const },
      };
    }
  }
}
