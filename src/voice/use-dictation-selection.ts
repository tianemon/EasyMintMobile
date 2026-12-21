import { useEffect, useRef, useState } from 'react';
import type { TextInputProps } from 'react-native';

type Selection = NonNullable<TextInputProps['selection']>;

export function insertDictation(draft: string, text: string, selection?: Selection) {
  const start = Math.min(selection?.start ?? draft.length, draft.length);
  const end = Math.min(selection?.end ?? start, draft.length);
  const cursor = start + text.length;
  return { text: draft.slice(0, start) + text + draft.slice(end), selection: { start: cursor, end: cursor } };
}

export function useDictationSelection(owner: string) {
  const range = useRef<Selection | undefined>(undefined);
  const anchor = useRef<{ draft: string; selection?: Selection } | undefined>(undefined);
  const [selection, setSelection] = useState<Selection>();
  useEffect(() => { range.current = undefined; anchor.current = undefined; setSelection(undefined); }, [owner]);
  useEffect(() => {
    if (!selection) return;
    const frame = requestAnimationFrame(() => setSelection(undefined));
    return () => cancelAnimationFrame(frame);
  }, [selection]);
  const onSelectionChange: TextInputProps['onSelectionChange'] = event => { range.current = event.nativeEvent.selection; };
  function begin(draft: string) { anchor.current = { draft, selection: range.current }; }
  function insert(draft: string, text: string) {
    const result = insertDictation(draft, text, anchor.current?.draft === draft ? anchor.current.selection : range.current);
    anchor.current = undefined;
    range.current = result.selection;
    setSelection(result.selection);
    return result.text;
  }
  return { begin, insert, selection, onSelectionChange };
}
