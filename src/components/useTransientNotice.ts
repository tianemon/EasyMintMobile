import { useCallback, useEffect, useRef, useState } from 'react';

const AUTO_DISMISS_MS = 3000;

/** Each new event gets its own timeout, even when the message text repeats. */
export function useTransientNotice() {
  const [message, setMessage] = useState('');
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const publish = useCallback((next: string) => {
    clearTimeout(timer.current);
    timer.current = undefined;
    setMessage(next);
    if (next) timer.current = setTimeout(() => {
      timer.current = undefined;
      setMessage('');
    }, AUTO_DISMISS_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return [message, publish] as const;
}
