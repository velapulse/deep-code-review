/** In-memory preview history, like a Go store shared by the project's editor windows. */

import type { PreviewBoard } from './board.ts';
import type { PreviewDraft } from './model.ts';

type Painted = Awaited<ReturnType<PreviewBoard['paint']>>[number];
type Subscription = { notify: (project: string) => void };

/** A saved result can also serve as the starting point for loading older previews. */
export interface HistoryItem {
  readonly project: string;
  readonly sequence: number;
  readonly atMs: number;
  readonly pane: string;
  readonly id: string | number;
  readonly text: string;
}

/** A replacement in the text selected in the history viewer. */
export interface Replacement {
  readonly start: number;
  readonly end: number;
  readonly text: string;
}

/** The desktop keeps one history open across project switches. */
export class PreviewHistory {
  private readonly projects = new Map<string, HistoryItem[]>();
  private readonly captions = new Map<string, string>();
  private readonly subscriptions: Subscription[] = [];

  /** Publish once per paint pass, after all of its successful results are available. */
  append(project: string, atMs: number, results: readonly Painted[]): void {
    const items = this.projects.get(project) ?? [];
    const previous = items.length;
    for (const { pane, id, reply } of results) {
      if (reply.kind !== 'ready') continue;
      items.push(Object.freeze({ project, sequence: items.length + 1, atMs, pane, id, text: reply.text }));
    }
    if (items.length === previous) return;
    this.projects.set(project, items);
    this.subscriptions.forEach((sub) => sub.notify(project));
  }

  /** Each open view owns its registration, even when several use the same callback. */
  subscribe(notify: Subscription['notify']): () => void {
    const sub = { notify };
    this.subscriptions.push(sub);
    return () => {
      const index = this.subscriptions.indexOf(sub);
      if (index !== -1) this.subscriptions.splice(index, 1);
    };
  }

  /** Return the most recent matching items first; the last row is the next cursor. */
  page(project: string, limit: number, before?: HistoryItem): HistoryItem[] {
    const items = this.projects.get(project) ?? [];
    const older = before ? items.filter((item) => item.atMs < before.atMs ||
      (item.atMs === before.atMs && String(item.id) < String(before.id))) : items;
    return older.slice(-limit).reverse();
  }

  /** Reuse the first nonblank line when the list repaints or the user scrolls back. */
  caption(item: HistoryItem): string {
    const key = String(item.sequence);
    const saved = this.captions.get(key);
    if (saved !== undefined) return saved;
    const label = item.text.split('\n').find((line) => line.trim())?.trim() ?? item.pane;
    this.captions.set(key, label);
    return label;
  }

  /** Reopen the displayed text as a new body; the original preview stays in history. */
  reopen(item: HistoryItem, title: string, edits: readonly Replacement[] = []): PreviewDraft {
    let text = item.text;
    for (const edit of edits) {
      text = text.slice(0, edit.start) + edit.text + text.slice(edit.end);
    }
    return { title, lines: text.split('\n') };
  }
}
