import type { RemoteClient } from '../connection/remote-client';

type Scope = {
  client: Pick<RemoteClient, 'command'> | null;
  projectId?: string;
  sessionId?: string;
  enabled?: boolean;
  provider: { currentModel: string } | null;
  model?: string | null;
  thinking: string;
  randomId: () => string;
};

/** Capture the paired desktop and conversation once, including for cancellation. */
export function projectPromptOptimizer({ client, projectId, sessionId, enabled, provider, model, thinking, randomId }: Scope) {
  if (!client || !projectId || !enabled || !provider) return undefined;
  const scope = { projectId, sessionId };
  const selectedModel = model || provider.currentModel || undefined;
  return async (prompt: string, signal: AbortSignal) => {
    if (signal.aborted) return '';
    const requestId = randomId();
    const cancel = () => {
      void client.command('prompt.optimize.cancel', { ...scope, data: { requestId }, timeoutMs: 4_000 }).catch(() => {});
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      const result = await client.command<{ text: string }>('prompt.optimize', {
        ...scope, data: { requestId, prompt, model: selectedModel, thinkingLevel: thinking },
      });
      return !signal.aborted && typeof result.text === 'string' ? result.text.trim() : '';
    } finally {
      signal.removeEventListener('abort', cancel);
    }
  };
}
