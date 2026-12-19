/**
 * A throw is an ephemeral visual cue, not delivery. The only source for the file
 * is the already-published chat card. No network fetch, persistence or chat cursor.
 */
export type WatchThrows = (receive: (fileId: string) => void, play?:import('./mobile-pet').PlayMobilePet) => (() => void) | undefined;
export const PET_THROW = 'mintbot:pet-throw';
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
export const validGeneration = (value: string) => value === 'initial' || uuid.test(value);

export function throwReceiver(
  instanceId: string, generation: string, subscriptionId: string, receive: (fileId: string) => void,
) {
  const seen = new Set<string>();
  return (frame: unknown) => {
    if (!frame || typeof frame !== 'object' || 'id' in frame || !('channel' in frame)
      || frame.channel !== PET_THROW || !('value' in frame) || !frame.value || typeof frame.value !== 'object') return;
    const value = frame.value as Record<string, unknown>;
    if (value.instanceId !== instanceId || value.generation !== generation || value.subscriptionId !== subscriptionId ||
      typeof value.id !== 'string' || !uuid.test(value.id) || seen.has(value.id) ||
      typeof value.fileId !== 'string' || !uuid.test(value.fileId)) return;
    if (seen.size >= 128) seen.delete(seen.values().next().value!);
    seen.add(value.id);
    receive(value.fileId);
  };
}

export type Box = { x: number; y: number; width: number; height: number };
export function landingBox(stage: Box, card: Box): Box | undefined {
  if (![...Object.values(stage), ...Object.values(card)].every(Number.isFinite)
    || stage.width < 160 || stage.height < 156 || card.width <= 0 || card.height <= 0) return;
  const x = card.x - stage.x;
  const y = card.y - stage.y;
  if (x < 0 || y < 0 || x + card.width > stage.width || y + card.height > stage.height) return;
  return { x, y, width: card.width, height: card.height };
}

/** Paper and landing highlight follow the 3D catch duration, starting on first render. */
export function catchMotion(stage: Box, card: Box) {
  const x = card.x + card.width / 2;
  const y = card.y + card.height / 2;
  const side = x <= stage.width / 2 ? 1 : -1;
  const handX = Math.min(stage.width - 56, Math.max(56, x + side * 86));
  const handY = Math.max(82, Math.min(stage.height - 74, y + (y < 156 ? 84 : -72)));
  const times = [0, .12, .22, .32, .4, .49, .59, .7, .8, .87, 1];
  return {
    times,
    bodyX: [handX + side * 30, handX + side * 8, handX, handX, handX, handX, handX, handX - side * 8,
      handX - side * 8, handX, handX + side * 10],
    bodyY: [handY + 8, handY, handY + 3, handY - 18, handY - 9, handY + 3, handY, handY - 4, handY, handY, handY + 8],
    bodyScale: [.55, .96, .9, 1.04, 1, .94, 1, 1, 1, .97, .75],
    paperX: [handX - side * 42, handX - side * 27, handX - side * 14, handX, handX, handX, handX,
      (handX + x) / 2, x, x, x],
    paperY: [-34, handY * .20 - 24, handY * .55 - 14, handY - 16, handY - 2, handY + 14, handY + 9,
      Math.max(23, (handY + y) / 2 - 42), y, y, y],
    paperScale: [1, 1, .92, .72, .68, .73, .72, .8, .52, 0, 0],
    angle: [-24, -14, 7, -6, 4, 0, 0, -18, 5, 0, 0].map(v => side * v),
  };
}

/** A mounted ref alone does not imply visibility: the inverted FlatList keeps offscreen cells alive. */
export function fileTargets<T>() {
  const mounted = new Map<string, Set<T>>();
  let cancel: (() => void) | undefined;
  return {
    candidates: (id: string) => [...(mounted.get(id) ?? [])],
    has: (id: string, node: T) => mounted.get(id)?.has(node) === true,
    register(id: string, node: T) {
      const nodes = mounted.get(id) ?? new Set<T>();
      mounted.set(id, nodes);
      nodes.add(node);
      return () => {
        nodes.delete(node);
        if (!nodes.size) mounted.delete(id);
      };
    },
    watch(onMove: () => void) {
      cancel = onMove;
      return () => { if (cancel === onMove) cancel = undefined; };
    },
    moved() { cancel?.(); },
  };
}
