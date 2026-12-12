/** Rendering and option defaults, like a Go package of pure helpers. */

import type { Render, RenderOptions } from './model.ts';

const defaults: RenderOptions = { showTitle: true };

/** Convert caller overrides to the options shared by all renderers. */
export function resolveOptions(options: Partial<RenderOptions> = {}): RenderOptions {
  return { showTitle: options.showTitle || defaults.showTitle };
}

/** Render plain text without performing delivery or changing the draft. */
export const renderText: Render = async ({ draft, options }) => {
  const lines = options.showTitle ? [draft.title, ...draft.lines] : draft.lines;
  return { kind: 'ready', text: lines.join('\n') };
};
