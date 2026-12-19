export type MobileVoiceCard = {
  queryPreview?: string;
  id: string;
  started: number;
  endedAt?: number;
  summary: string;
  complete: boolean;
  completed: boolean;
  count: number;
};

type MessagePosition = { ref: string; timestamp: number };
export type MiBoTimelineRow<T extends MessagePosition> =
  | { key: string; message: T }
  | { key: string; voice: MobileVoiceCard };

export function endedVoiceCards(cards: readonly MobileVoiceCard[]): MobileVoiceCard[] {
  return cards.filter(card => card.completed === true && typeof card.complete === 'boolean');
}

/** Insert calls beside chat messages without changing the host's ordering for equal-time messages. */
export function voiceTimeline<T extends MessagePosition>(
  messages: readonly T[], calls: readonly MobileVoiceCard[],
): MiBoTimelineRow<T>[] {
  const cards = endedVoiceCards(calls).sort((a, b) => (b.endedAt ?? b.started) - (a.endedAt ?? a.started));
  const rows: MiBoTimelineRow<T>[] = [];
  let index = 0;
  function pushCall() {
    const voice = cards[index++]!;
    rows.push({ key: 'voice:' + voice.id, voice });
  }
  for (const message of messages) {
    while (index < cards.length && (cards[index]!.endedAt ?? cards[index]!.started) > message.timestamp) pushCall();
    rows.push({ key: message.ref, message });
  }
  while (index < cards.length) pushCall();
  return rows;
}
