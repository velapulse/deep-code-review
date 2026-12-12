/** In-memory job store, like a Go package that owns a map and its state transitions. */

import type { PreviewDraft, PreviewRequest, RenderInput, RenderOptions } from './model.ts';
import { resolveOptions } from './preview.ts';

type State =
  | { kind: 'queued'; readyAtMs: number }
  | { kind: 'rendering' }
  | { kind: 'ready'; text: string }
  | { kind: 'failed'; message: string }
  | { kind: 'canceled' };

/** The outcomes a worker may commit after a renderer finishes. */
export type Settlement = Extract<State, { kind: 'queued' | 'ready' | 'failed' }>;

type Job = {
  draft: PreviewDraft;
  options: RenderOptions;
  attempts: number;
  state: State;
};
type Claim = { readonly id: string; readonly input: RenderInput };
type Snapshot = { readonly attempts: number; readonly state: Readonly<State> };

/** Owns job state in one JS event loop; it does not own the clock or execute renders. */
export class PreviewQueue {
  private readonly jobs = new Map<string, Job>();

  /** Accept a fresh ID and capture the input for later rendering. */
  enqueue(request: PreviewRequest): void {
    if (this.jobs.has(request.id)) {
      throw new Error(`duplicate preview ID: ${request.id}`);
    }
    this.jobs.set(request.id, {
      draft: { ...request.draft },
      options: resolveOptions(request.options),
      attempts: 0,
      state: { kind: 'queued', readyAtMs: request.readyAtMs },
    });
  }

  /** Take the next due job and record the attempt before returning it to the worker. */
  claim(nowMs: number): Claim | undefined {
    for (const [id, job] of this.jobs) {
      if (job.state.kind !== 'queued' || job.state.readyAtMs > nowMs) continue;
      job.state = { kind: 'rendering' };
      job.attempts += 1;
      return { id, input: { draft: job.draft, options: job.options, attempt: job.attempts } };
    }
    return undefined;
  }

  /** Apply the render result, or return false if the job can no longer accept one. */
  settle(id: string, next: Settlement): boolean {
    const job = this.jobs.get(id);
    if (!job) return false;
    job.state = { ...next };
    return true;
  }

  /** Stop a queued or in-flight job. An already terminal job is left alone. */
  cancel(id: string): boolean {
    const job = this.jobs.get(id);
    if (job?.state.kind !== 'queued' && job?.state.kind !== 'rendering') return false;
    job.state = { kind: 'canceled' };
    return true;
  }

  /** Copy the state for UI polling without exposing the mutable job record. */
  snapshot(id: string): Snapshot | undefined {
    const job = this.jobs.get(id);
    return job && { attempts: job.attempts, state: { ...job.state } };
  }
}
