/** Domain contracts, like a Go file of shared structs and function types. */

/** The caller may reuse its draft after submitting it to the queue. */
export interface PreviewDraft {
  readonly title: string;
  readonly lines: readonly string[];
}

/** The resolved options passed to any renderer. */
export interface RenderOptions {
  readonly showTitle: boolean;
}

export interface PreviewRequest {
  /** Unique for this queue's lifetime. */
  readonly id: string;
  readonly draft: PreviewDraft;
  readonly options?: Partial<RenderOptions>;
  /** First eligible time, in epoch milliseconds. */
  readonly readyAtMs: number;
}

export interface RenderInput {
  readonly draft: PreviewDraft;
  readonly options: RenderOptions;
  /** Number of render invocations, including this one. */
  readonly attempt: number;
}

/** A renderer can produce text, ask for a retry, or report a terminal error. */
export type RenderReply =
  | { kind: 'ready'; text: string }
  | { kind: 'deferred'; afterSeconds?: number }
  | { kind: 'failed'; message: string };

/** Local rendering port; the queue has no dependency on a concrete renderer. */
export type Render = (input: RenderInput) => Promise<RenderReply>;

export interface RetryPolicy {
  /** Total invocations allowed, including the first. */
  readonly maxAttempts: number;
  /** Delay when a deferred reply supplies no duration. */
  readonly fallbackDelayMs: number;
}
