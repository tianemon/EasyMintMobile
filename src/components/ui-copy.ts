/** Format only the copy displayed by a UI control; leave the original data intact. */
export function uiCopy(text: string): string {
  return text.replace(/。+(?=\s*$)/u, '');
}
