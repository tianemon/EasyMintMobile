import { useSyncExternalStore } from 'react';
import { AccessibilityInfo } from 'react-native';

const listeners = new Set<() => void>();
let current = true;
let subscription: { remove(): void } | undefined;
let generation = 0;
const snapshot = () => current;

function publish(value: boolean) {
  if (value === current) return;
  current = value;
  for (const notify of listeners) notify();
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  if (!subscription) {
    const version = ++generation;
    let receivedEvent = false;
    subscription = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      if (version !== generation) return;
      receivedEvent = true;
      publish(value);
    });
    void AccessibilityInfo.isReduceMotionEnabled().then(value => {
      if (version === generation && !receivedEvent) publish(value);
    }).catch(() => {});
  }
  return () => {
    listeners.delete(notify);
    if (listeners.size) return;
    ++generation;
    subscription?.remove();
    subscription = undefined;
    current = true;
  };
}

/** Wait for the system preference before running non-essential motion. */
export function useReduceMotion(): boolean {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
