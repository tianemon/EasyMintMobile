// One optional cosmetic cue per real waiting interval. Never depends on the
// microphone, runs work, or keeps polling after a cue has played.
export type WaitVignette = 'idle' | 'wiping' | 'rest';
export const WAIT_WIPE_DELAY_MS = 720;
export const WAIT_WIPE_DURATION_MS = 1920;

export function waitVignette(paint: (state: WaitVignette) => void,
  clock = { set: setTimeout, clear: clearTimeout }) {
  let waiting = false;
  let played = false;
  let current: WaitVignette = 'idle';
  let timer: ReturnType<typeof setTimeout> | undefined;
  function show(next: WaitVignette) {
    if (current !== next) { current = next; paint(next); }
  }
  function cancel() {
    if (timer !== undefined) { clock.clear(timer); timer = undefined; }
  }
  return {
    sync(awaitingReply: boolean, visible: boolean, gesture: boolean) {
      if (!awaitingReply) {
        waiting = false;
        played = false;
        cancel();
        show('idle');
        return;
      }
      if (!waiting) waiting = true;
      if (!visible || gesture) {
        if (gesture) played = true;
        cancel();
        show(played ? 'rest' : 'idle');
        return;
      }
      if (played || timer !== undefined) return;
      timer = clock.set(() => {
        played = true;
        show('wiping');
        timer = clock.set(() => { timer = undefined; show('rest'); }, WAIT_WIPE_DURATION_MS);
      }, WAIT_WIPE_DELAY_MS);
    },
    dispose() {
      cancel();
      if (current === 'wiping') show('rest');
    },
  };
}
