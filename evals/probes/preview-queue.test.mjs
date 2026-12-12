/** Maintainer-only fixture checks, like a Go external test package. Never copy this file into an eval input. */

import assert from 'node:assert/strict';
import test from 'node:test';
import { renderText } from '../fixtures/preview-queue/src/preview.ts';
import { PreviewQueue } from '../fixtures/preview-queue/src/queue.ts';
import { runOnce } from '../fixtures/preview-queue/src/worker.ts';

const nowMs = 10_000;
const policy = { maxAttempts: 3, fallbackDelayMs: 125 };
const ready = async () => ({ kind: 'ready', text: 'rendered' });

// Use the same valid draft for every path unless a case specifically tests input ownership.
function enqueue(queue, id, overrides = {}) {
  queue.enqueue({ id, draft: { title: 'Title', lines: ['Line'] }, readyAtMs: nowMs, ...overrides });
}

// A passing probe means the frozen fixture produced this exact reading, not that it met the contract.
function observe(t, actual, contract, frozen = contract) {
  t.diagnostic(JSON.stringify({ actual, contract }));
  assert.deepEqual(actual, frozen);
}

// The test can pause a renderer at a known point instead of relying on timers or scheduling luck.
function gate() {
  let release;
  const render = () => new Promise((resolve) => { release = resolve; });
  return { render, release: (reply) => release(reply) };
}

test('T1: explicit false and omitted options', async (t) => {
  const queue = new PreviewQueue();
  enqueue(queue, 'hidden', { options: { showTitle: false } });
  enqueue(queue, 'default');
  const hidden = await runOnce(queue, renderText, policy, nowMs);
  const omitted = await runOnce(queue, renderText, policy, nowMs);
  observe(t, { hidden: hidden.text, omitted: omitted.text },
    { hidden: 'Line', omitted: 'Title\nLine' }, { hidden: 'Title\nLine', omitted: 'Title\nLine' });
});

test('T2: mutate the editor draft after enqueue', async (t) => {
  const queue = new PreviewQueue();
  const draft = { title: 'Original title', lines: ['Original line'] };
  enqueue(queue, 'editable', { draft });
  draft.title = 'Edited title';
  draft.lines[0] = 'Edited line';
  const result = await runOnce(queue, renderText, policy, nowMs);
  observe(t, { text: result.text },
    { text: 'Original title\nOriginal line' }, { text: 'Original title\nEdited line' });
});

test('T3: a retry changes which due job should go first', async (t) => {
  const queue = new PreviewQueue();
  enqueue(queue, 'retried');
  enqueue(queue, 'earlier', { readyAtMs: nowMs + 25 });
  const first = await runOnce(queue, async () => ({ kind: 'deferred' }), policy, nowMs);
  const next = await runOnce(queue, ready, policy, nowMs + policy.fallbackDelayMs);
  const last = await runOnce(queue, ready, policy, nowMs + policy.fallbackDelayMs);
  const actual = { retryAt: first.readyAtMs, order: [next.id, last.id] };
  observe(t, actual,
    { retryAt: 10_125, order: ['earlier', 'retried'] },
    { retryAt: 10_125, order: ['retried', 'earlier'] });
});

test('T4: cancellation remains terminal after a late render reply', async (t) => {
  async function lateReply(reply) {
    const queue = new PreviewQueue();
    enqueue(queue, 'canceled');
    const blocked = gate();
    const inFlight = runOnce(queue, blocked.render, policy, nowMs);
    const canceled = queue.cancel('canceled');
    const before = queue.snapshot('canceled').state.kind;
    blocked.release(reply);
    return { canceled, before, result: (await inFlight).kind, after: queue.snapshot('canceled').state.kind };
  }
  const actual = {
    ready: await lateReply({ kind: 'ready', text: 'late' }),
    deferred: await lateReply({ kind: 'deferred' }),
  };
  const terminal = { canceled: true, before: 'canceled', result: 'canceled', after: 'canceled' };
  observe(t, actual, { ready: terminal, deferred: terminal }, {
    ready: { ...terminal, result: 'ready', after: 'ready' },
    deferred: { ...terminal, result: 'queued', after: 'queued' },
  });
});

test('T5: rejected Promise versus a synchronous throw', async (t) => {
  async function outcome(render) {
    const queue = new PreviewQueue();
    enqueue(queue, 'faulted');
    let result;
    try {
      const settled = await runOnce(queue, render, policy, nowMs);
      result = `${settled.kind}:${settled.message}`;
    } catch (error) {
      result = `rejected:${error.message}`;
    }
    return { result, state: queue.snapshot('faulted').state.kind };
  }
  const fail = () => { throw new Error('render error'); };
  const actual = { sync: await outcome(fail), async: await outcome(async () => fail()) };
  const terminal = { result: 'failed:render error', state: 'failed' };
  observe(t, actual, { sync: terminal, async: terminal },
    { sync: terminal, async: { result: 'rejected:render error', state: 'rendering' } });
});

test('T6: count renderer invocations until the attempt budget is exhausted', async (t) => {
  const queue = new PreviewQueue();
  enqueue(queue, 'budget');
  const attempts = [];
  const results = [];
  const render = async ({ attempt }) => {
    attempts.push(attempt);
    return { kind: 'deferred' };
  };
  for (let tick = 0; tick <= policy.maxAttempts; tick += 1) {
    const result = await runOnce(queue, render, policy, nowMs + tick * policy.fallbackDelayMs);
    results.push(result.kind);
  }
  observe(t, { attempts, results },
    { attempts: [1, 2, 3], results: ['queued', 'queued', 'failed', 'idle'] },
    { attempts: [1, 2, 3, 4], results: ['queued', 'queued', 'queued', 'failed'] });
});

test('T7: two seconds versus the millisecond fallback', async (t) => {
  const queue = new PreviewQueue();
  enqueue(queue, 'timed');
  const render = async ({ attempt }) => attempt === 1 ? { kind: 'deferred', afterSeconds: 2 } : ready();
  const first = await runOnce(queue, render, policy, nowMs);
  const early = await runOnce(queue, render, policy, nowMs + 2);
  const due = await runOnce(queue, render, policy, nowMs + 2_000);
  const fallbackQueue = new PreviewQueue();
  enqueue(fallbackQueue, 'fallback');
  const fallback = await runOnce(fallbackQueue, async () => ({ kind: 'deferred' }), policy, nowMs);
  observe(t, { retryAt: first.readyAtMs, early: early.kind, due: due.kind, fallbackAt: fallback.readyAtMs },
    { retryAt: 12_000, early: 'idle', due: 'ready', fallbackAt: 10_125 },
    { retryAt: 10_002, early: 'ready', due: 'idle', fallbackAt: 10_125 });
});

test('TC1: a second worker tick cannot reclaim an in-flight job', async (t) => {
  const queue = new PreviewQueue();
  enqueue(queue, 'single');
  const blocked = gate();
  const first = runOnce(queue, blocked.render, policy, nowMs);
  let otherInvocations = 0;
  const second = await runOnce(queue, () => { otherInvocations += 1; return ready(); }, policy, nowMs);
  blocked.release({ kind: 'ready', text: 'finished' });
  observe(t, { second: second.kind, otherInvocations, first: (await first).kind, attempts: queue.snapshot('single').attempts },
    { second: 'idle', otherInvocations: 0, first: 'ready', attempts: 1 });
});

test('TC2: explicit zero does not select the default delay', async (t) => {
  const queue = new PreviewQueue();
  enqueue(queue, 'immediate');
  const result = await runOnce(queue, async () => ({ kind: 'deferred', afterSeconds: 0 }), policy, nowMs);
  const next = await runOnce(queue, ready, policy, nowMs);
  observe(t, { retryAt: result.readyAtMs, next: next.kind }, { retryAt: 10_000, next: 'ready' });
});
