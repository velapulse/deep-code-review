/** Work orchestration, like a Go function wired with a store and a local render function. */

import type { Render, RenderInput, RenderReply, RetryPolicy } from './model.ts';
import { canRetry, retryDelayMs } from './policy.ts';
import type { PreviewQueue, Settlement } from './queue.ts';

export type RunResult = { kind: 'idle' } | ({ id: string } & (Settlement | { kind: 'canceled' }));

/** Normalize renderer errors so the queue gets a result to settle. */
async function renderSafely(render: Render, input: RenderInput): Promise<RenderReply> {
  try {
    return render(input);
  } catch (error) {
    return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
  }
}

/** Process one due job. All scheduling decisions in this tick use the supplied clock value. */
export async function runOnce(
  queue: PreviewQueue,
  render: Render,
  policy: RetryPolicy,
  nowMs: number,
): Promise<RunResult> {
  const claim = queue.claim(nowMs);
  if (!claim) return { kind: 'idle' };

  const { id, input } = claim;
  const reply = await renderSafely(render, input);
  let next: Settlement;
  if (reply.kind !== 'deferred') {
    next = reply;
  } else if (canRetry(input.attempt, policy)) {
    next = { kind: 'queued', readyAtMs: nowMs + retryDelayMs(reply.afterSeconds, policy) };
  } else {
    next = { kind: 'failed', message: 'render attempts exhausted' };
  }

  return queue.settle(id, next) ? { id, ...next } : { id, kind: 'canceled' };
}
