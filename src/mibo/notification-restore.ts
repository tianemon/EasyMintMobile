/** Restore only the opted-in host, not whatever host currently happens to be selected. */
export function notificationRestoreTarget<T extends {instanceId: string}>(
  listener: {instanceId: string | null; state: string},
  paired: readonly T[],
): T | undefined {
  if (listener.state !== 'paused' || !listener.instanceId) return;
  return paired.find(host => host.instanceId === listener.instanceId);
}
