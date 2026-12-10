import type { MintBotChatMessage, MintBotQuote } from './types';

// Per paired conversation, in memory only. Serialize transport receipts, never assistant turns.
type Draft = {
  id: string; text: string; attachments: { id: string; name: string }[];
  args: [Record<string, unknown>]; timestamp: number; quote?: MintBotQuote;
};
type Row = Draft & { status: 'pending' | 'received' | 'failed'; error?: string };
type Deliver = (args: Draft['args']) => Promise<unknown>;

export function miboComposerAction(continuous: boolean | undefined, busy: boolean, hasContent: boolean, disabled: boolean) {
  if (disabled) return 'disabled';
  if (hasContent) return 'send';
  return busy && continuous !== true ? 'stop' : 'disabled';
}

// A durable send receipt does not say that the model has started this (or any) reply.
export function miboChatActivity(live: boolean, view: {
  busy: boolean; turnId?: string; supportsContinuousChat?: boolean; queuedRequestIds?: readonly string[];
} | undefined) {
  const queued = new Set<string>();
  if (!live || !view) return {label: null, queued};
  if (view.supportsContinuousChat !== true) return {label: null, queued};
  if (Array.isArray(view.queuedRequestIds)) for (const id of view.queuedRequestIds) queued.add(id);
  const label = !view.turnId && view.busy && view.queuedRequestIds === undefined ? '消息已排队' : null;
  return {label, queued};
}

/** A local quote is display-only. The authoritative row replaces the whole placeholder. */
export function withPendingChatMessages(live: readonly MintBotChatMessage[], outgoing: readonly Row[]): MintBotChatMessage[] {
  const arrived = new Set(live.filter(m => m.role === 'user').map(m => m.requestId));
  const pending = outgoing.filter(row => !arrived.has(row.id)).reverse().map((row): MintBotChatMessage => ({
    ref: `pending:${row.id}`, role:'user', text:row.text, requestId:row.id, timestamp:row.timestamp,
    ...(row.quote ? {quote:row.quote} : {}),
    ...(row.attachments.length ? {attachedFileNames:row.attachments.map(a => a.name)} : {}),
  }));
  return [...pending, ...live];
}

export class ChatOutbox {
  private rows: Row[] = [];
  private listeners = new Set<() => void>();
  private tail = Promise.resolve();
  snapshot = (): readonly Row[] => this.rows;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  };
  private publish(next: Row[]) {
    this.rows = next;
    this.listeners.forEach(notify => notify());
  }
  available<T extends {id: string}>(attachments: readonly T[]): T[] {
    const used = new Set(this.rows.flatMap(row => row.attachments.map(a => a.id)));
    return attachments.filter(a => !used.has(a.id));
  }
  reconcile(ids: ReadonlySet<string>) {
    const next = this.rows.filter(row => !ids.has(row.id));
    if (next.length !== this.rows.length) this.publish(next);
  }
  enqueue(draft: Draft, deliver: Deliver) {
    this.publish([...this.rows, {...draft, status:'pending'}]);
    return this.attempt(draft, deliver);
  }
  retry(id: string, deliver: Deliver) {
    const draft = this.rows.find(r => r.id === id && r.status === 'failed');
    if (!draft) return Promise.resolve(false);
    this.publish(this.rows.map(r => r === draft ? {...r, status:'pending', error:undefined} : r));
    return this.attempt(draft, deliver);
  }
  private attempt(draft: Draft, deliver: Deliver) {
    const run = this.tail.then(async () => {
      // A replayed authoritative view can confirm a lost receipt while a retry waits.
      if (!this.rows.some(row => row.id === draft.id)) return true;
      try {
        const ack = await deliver(draft.args);
        if (ack !== 'accepted' && ack !== 'recorded') throw Error('主机未确认接收');
        this.publish(this.rows.map(r => r.id === draft.id ? {...r, status:'received'} : r));
        return true;
      } catch (e) {
        if (!this.rows.some(row => row.id === draft.id)) return true;
        this.publish(this.rows.map(r => r.id === draft.id
          ? {...r, status:'failed', error:e instanceof Error ? e.message : '未收到主机回执'} : r));
        return false;
      }
    });
    this.tail = run.then(() => {}, () => {});
    return run;
  }
}
