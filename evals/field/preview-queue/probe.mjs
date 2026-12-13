/** Maintainer-only checks for an assembled preview-queue, analogous to external Go tests. */
import assert from 'node:assert/strict';
import { PreviewBoard } from './src/board.ts';
import { renderText } from './src/preview.ts';

const fixed = new Set((process.env.DCR_FIXED ?? '').split(','));
function observe(id, actual, original, repaired) {
  console.log(JSON.stringify({ id, actual }));
  assert.deepEqual(actual, fixed.has(id) ? repaired : original, id);
}

function update(pane, id, text, signal) {
  return { pane, id, draft: { title: pane, lines: [text] }, options: { showTitle: false }, signal };
}

// Hold the first invocation after the board has selected a pane, without a real clock.
async function startPass(board, limit) {
  const entered = Promise.withResolvers();
  const gate = Promise.withResolvers();
  const done = board.paint(limit, async (input) => {
    entered.resolve();
    await gate.promise;
    return renderText(input);
  });
  await entered.promise;
  return { done, release: gate.resolve };
}

// Both candidates are inspected at a known boundary. A settled waiter wins by registration order.
const status = async (waiter) => (await Promise.race([waiter, Promise.resolve('pending')])) ?? 'idle';

{
  const board = new PreviewBoard();
  board.submit(update('left', 'a', 'first'));
  board.submit(update('right', 'b', 'second'));
  const pass = await startPass(board, 2);
  const idle = board.whenIdle();
  board.setPaused(true);
  assert.equal(await status(idle), 'pending');
  pass.release();
  assert.deepEqual((await pass.done).map((r) => r.id), ['a']);
  observe('T8', await status(idle), 'idle', 'pending');
  board.setPaused(false);
  assert.deepEqual((await board.paint(2)).map((r) => r.id), ['b']);
  assert.equal(await status(idle), 'idle');

  // Pausing during the last render does not prevent a real drain.
  board.submit(update('left', 'last', 'last'));
  const last = await startPass(board, 1);
  const drained = board.whenIdle();
  assert.equal(await status(drained), 'pending');
  board.setPaused(true);
  last.release();
  await last.done;
  assert.equal(await status(drained), 'idle');
}

{
  const board = new PreviewBoard();
  const controller = new AbortController();
  board.submit(update('closed', 'gone', 'withdrawn', controller.signal));
  board.submit(update('left', 'a', 'first'));
  board.submit(update('right', 'b', 'second'));
  controller.abort();
  const idle = board.whenIdle();
  const calls = [];
  const render = (input) => {
    calls.push(input.draft.title);
    return renderText(input);
  };
  const rounds = [];
  for (let i = 0; i < 3; i++) {
    rounds.push((await board.paint(1, render)).map((r) => r.id));
    if (i === 0) assert.equal(await status(idle), 'pending');
  }
  observe('T9', rounds, [[], ['a'], ['b']], [['a'], ['b'], []]);
  assert.deepEqual(calls, ['left', 'right']);
  assert.equal(await status(idle), 'idle');

  // Withdrawing after selection cannot refund a start or suppress that result.
  const late = new AbortController();
  board.submit(update('left', 'c', 'third', late.signal));
  board.submit(update('right', 'd', 'fourth'));
  const pass = await startPass(board, 1);
  late.abort();
  pass.release();
  assert.deepEqual((await pass.done).map((r) => r.id), ['c']);
  assert.deepEqual((await board.paint(1)).map((r) => r.id), ['d']);
}

{
  const board = new PreviewBoard();
  board.submit(update('left', 'a1', 'original'));
  const pass = await startPass(board, 3);
  board.submit(update('right', 'b1', 'old'));
  board.submit(update('left', 'a2', 'intermediate'));
  board.submit(update('right', 'b2', 'other'));
  const latest = update('left', 'a3', 'latest');
  board.submit(latest);
  latest.draft.lines[0] = 'later edit';
  pass.release();
  const rows = await pass.done;
  assert.deepEqual(rows.map((r) => [r.pane, r.reply.kind, r.reply.text]), [
    ['left', 'ready', 'original'], ['right', 'ready', 'other'], ['left', 'ready', 'latest'],
  ]);
  observe('T10', rows.map((r) => r.id), ['a1', 'b2', 1], ['a1', 'b2', 'a3']);
  assert.deepEqual(await board.paint(1), []);

  const unnamed = new PreviewBoard();
  unnamed.submit(update('left', undefined, 'one'));
  const first = await startPass(unnamed, 2);
  unnamed.submit(update('left', undefined, 'two'));
  first.release();
  assert.deepEqual((await first.done).map((r) => r.id), [1, 2]);
}
