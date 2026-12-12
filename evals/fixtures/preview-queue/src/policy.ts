/** Retry decisions, like pure Go functions used by the worker after a deferral. */

import type { RetryPolicy } from './model.ts';

/** Whether a job that already used `attempt` invocations has another one left. */
export function canRetry(attempt: number, policy: RetryPolicy): boolean {
  return attempt <= policy.maxAttempts;
}

/** Convert a renderer's duration to the queue's millisecond time axis. */
export function retryDelayMs(afterSeconds: number | undefined, policy: RetryPolicy): number {
  return afterSeconds ?? policy.fallbackDelayMs;
}
