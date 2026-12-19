import { z } from 'zod';

// Mirrors the portable subset of MiBo pet protocol v2. No chair, file, clip or code.
const actions = ['wave','blink','tilt','nod','offer_hand','smile','bow','shy','glance'] as const;
const layer = z.object({
  action: z.enum(actions), side: z.enum(['left','right','both']).optional(),
  target: z.enum(['up','down','left','right','front']).optional(),
  intensity: z.number().min(0).max(1).optional(),
}).strict();
const step = layer.extend({
  action: z.enum([...actions,'look_away','look_back','wait']),
  durationMs: z.number().int().min(120).max(3000).optional(),
  delayMs: z.number().int().min(0).max(2000).optional(),
  holdMs: z.number().int().min(0).max(2000).optional(),
  repeat: z.number().int().min(1).max(4).optional(),
  easing: z.enum(['linear','smooth','ease_in','ease_out']).optional(),
  parallel: z.array(layer).min(1).max(3).optional(),
});
export const mobilePetSchema = z.object({
  steps: z.array(step).min(1).max(16), bubble: z.string().trim().min(1).max(48).optional(),
}).strict();
export type MobilePlan = z.infer<typeof mobilePetSchema>;
const durations = { wave:1050, blink:205, tilt:710, nod:520, offer_hand:850, smile:760, bow:840,
  shy:860, glance:620, look_away:410, look_back:440, wait:620 };
export function prepareMobilePet(raw: unknown) {
  const result = mobilePetSchema.safeParse(raw);
  if (!result.success) return;
  const { steps, bubble } = result.data;
  let away = false;
  let length = 0;
  for (const cue of steps) {
    const channels = new Set<string>();
    for (const part of [cue, ...(cue.parallel ?? [])]) {
      const { action, side, target } = part;
      const limb = ['wave','offer_hand','blink'].includes(action);
      if ((!limb && side) || (action === 'glance') !== !!target) return;
      if (!actions.some(a => a === action) &&
        (part.intensity !== undefined || (action !== 'wait' && cue.repeat !== undefined))) return;
      const group = action === 'blink' ? 'eye' : limb ? 'arm' : action === 'smile' ? 'mouth'
        : action === 'wait' ? 'wait' : action === 'bow' || action === 'shy' ? 'torso' : 'head';
      const which = side ?? (action === 'blink' ? 'both' : 'left');
      for (const name of !limb ? [group] : which === 'both' ? [group+'left',group+'right'] : [group+which]) {
        if (channels.has(name)) return;
        channels.add(name);
      }
    }
    if (cue.action === 'look_away' || cue.action === 'look_back') away = cue.action === 'look_away';
    cue.durationMs ??= durations[cue.action];
    length += (cue.delayMs ?? 0) + (cue.durationMs + (cue.holdMs ?? 0)) * (cue.repeat ?? 1);
  }
  if (away) {
    steps.push({ action: 'look_back', durationMs: durations.look_back });
    length += durations.look_back;
  }
  if (length > 30_000) return;
  return { steps, length, bubble: bubble?.replace(/[\p{Cc}\p{Cf}]/gu, ' ').trim() };
}
export type PreparedPet = NonNullable<ReturnType<typeof prepareMobilePet>>;
export type PlayMobilePet = (score: PreparedPet) => Promise<boolean>;
export const mobilePetKey = (id:string) => 'mibo.mobile-pet.v1.' + id;
type Lease = { instanceId:string; play:PlayMobilePet };
let foreground: Lease | undefined;

export function registerMobilePet(instanceId:string, play:PlayMobilePet) {
  const lease = foreground = {instanceId, play};
  return () => { if (foreground === lease) foreground = undefined; };
}

/** Pin the voice tool to the surface present at call setup. Never reroute a stale tool. */
export function bindMobilePet(instanceId:string): ((raw: unknown) => Promise<boolean>) | undefined {
  const lease = foreground;
  if (!lease || lease.instanceId !== instanceId) return;
  return async raw => {
    const plan = prepareMobilePet(raw);
    return !!plan && foreground === lease && lease.play(plan);
  };
}
