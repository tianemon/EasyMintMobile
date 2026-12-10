import { useEffect, useRef, useState } from 'react';
import { endedVoiceCards, type MobileVoiceCard } from './voice-cards';

type Rpc = <T>(method: string, args?: unknown[]) => Promise<T> | undefined;
const empty: readonly MobileVoiceCard[] = [];

export function useChatVoiceCards(rpc: Rpc, hostId: string | undefined, generation: string | undefined, revision: number) {
  const [snapshot, setSnapshot] = useState<{ hostId: string; generation: string; cards: MobileVoiceCard[] }>();
  const refresh = useRef<(() => void) | undefined>(undefined);
  useEffect(() => {
    if (!hostId || !generation) return;
    let active = true, inFlight = false, pending = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function read() {
      if (!active) return;
      inFlight = true;
      pending = false;
      try {
        const cards = await rpc<MobileVoiceCard[]>('voice-alpha-history', [{ kind: 'list' }]);
        if (active && Array.isArray(cards)) setSnapshot({ hostId: hostId!, generation: generation!, cards: endedVoiceCards(cards) });
      } catch {
        // An offline refresh must not clear the last confirmed cards for this host/generation.
      } finally {
        inFlight = false;
        if (pending) queue();
      }
    }
    function queue() {
      if (!active) return;
      if (inFlight) { pending = true; return; }
      if (timer !== undefined) return;
      // Main chat revisions can arrive in bursts during streaming.
      timer = setTimeout(() => { timer = undefined; void read(); }, 300);
    }
    refresh.current = queue;
    return () => { active = false; refresh.current = undefined; clearTimeout(timer); };
  }, [rpc, hostId, generation]);
  useEffect(() => refresh.current?.(), [rpc, hostId, generation, revision]);
  return snapshot && snapshot.hostId === hostId && snapshot.generation === generation ? snapshot.cards : empty;
}
