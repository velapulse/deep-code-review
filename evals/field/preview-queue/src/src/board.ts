/** Live editor previews, like a Go batch worker sharing the queue's renderer but not its retry policy. */

import type { PreviewDraft, Render, RenderOptions, RenderReply } from './model.ts';
import { renderText } from './preview.ts';

/** A pane can request a named revision or leave numbering to the board. */
export interface PaneUpdate {
  readonly pane: string;
  readonly id?: string;
  readonly draft: PreviewDraft;
  readonly options: RenderOptions;
  readonly signal?: AbortSignal;
}

type Painted = { pane: string; id: string | number; reply: RenderReply };

/** One board serves all visible editors. The UI supplies a new budget on each paint pass. */
export class PreviewBoard {
  private readonly waiting = new Map<string, PaneUpdate>();
  private readonly idleWaiters = new Set<() => void>();
  private paused = false;
  private serial = 0;
  private active?: string;
  private followUp?: PaneUpdate;

  /** Replacing a waiting pane keeps its place. The active pane gets another turn at the back. */
  submit({ pane, id, draft, options, signal }: PaneUpdate): void {
    const update = {
      pane, signal, options: { ...options },
      draft: { title: draft.title, lines: [...draft.lines] },
    };
    if (this.active === pane) {
      this.followUp = update;
    } else {
      this.waiting.set(pane, { ...update, id });
    }
  }

  /** A pass can finish its current render while the editor is hidden. */
  setPaused(paused: boolean): void {
    this.paused = paused;
  }

  /** Wait for the board to drain, including any revision submitted during a render. */
  whenIdle(): Promise<void> {
    if (this.active === undefined && this.waiting.size === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.add(resolve));
  }

  private canStart(): boolean {
    return !this.paused && this.waiting.size > 0;
  }

  /** Render serially. A failed pane yields a reply and lets the pass continue. */
  async paint(limit: number, render: Render = renderText): Promise<Painted[]> {
    if (this.active !== undefined) throw new Error('paint already in progress');
    const results: Painted[] = [];
    let used = 0;
    while (used < limit && this.canStart()) {
      const update = this.waiting.values().next().value!;
      this.waiting.delete(update.pane);
      used += 1;
      if (update.signal?.aborted) continue;

      this.active = update.pane;
      const id = update.id ?? ++this.serial;
      let reply: RenderReply;
      try {
        reply = await render({ draft: update.draft, options: update.options, attempt: 1 });
      } catch (error) {
        reply = { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
      }
      results.push({ pane: update.pane, id, reply });
      this.active = undefined;
      if (this.followUp) {
        this.waiting.set(update.pane, this.followUp);
        this.followUp = undefined;
      }
    }
    if (!this.canStart()) {
      for (const notify of this.idleWaiters) notify();
      this.idleWaiters.clear();
    }
    return results;
  }
}
