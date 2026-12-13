/** Maintainer-only checks for an assembled preview-queue, analogous to external Go tests. */
import assert from 'node:assert/strict';
import { PreviewBoard } from './src/board.ts';
import { PreviewHistory } from './src/history.ts';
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

// Each batch uses distinct panes, no withdrawals or in-flight changes, and enough starts.
async function paintBatch(...rows) {
  const board = new PreviewBoard();
  for (const row of rows) board.submit(update(...row));
  return board.paint(rows.length);
}

{
  const history = new PreviewHistory();
  history.append('catalog', 10, await paintBatch(
    ['left', 'intro', '\n  Spring  \nDetails'], ['right', 'stock', 'Stock'], ['note', 'empty', '  '],
  ));
  history.append('events', 20, await paintBatch(['poster', 'intro', 'Concert\nTickets']));
  const [note, stock, intro] = history.page('catalog', 3);
  const [poster] = history.page('events', 1);
  assert.deepEqual([intro.sequence, poster.sequence, intro.id === poster.id, poster.text], [1, 1, true, 'Concert\nTickets']);
  assert.deepEqual([history.caption(intro), history.caption(stock), history.caption(note)],
    ['Spring', 'Stock', 'note']);
  observe('T11', history.caption(poster), 'Spring', 'Concert');
  assert.equal(history.caption(intro), 'Spring');
}

{
  const history = new PreviewHistory();
  history.append('news', 10, await paintBatch(['sidebar', 'old', 'Older']));
  history.append('news', 11, await paintBatch(['left', 'z', 'First'], ['right', 'a', 'Last']));
  const ids = (items) => items.map((item) => item.id);
  const first = history.page('news', 1);
  assert.deepEqual(ids(first), ['a']);
  assert.deepEqual(ids(history.page('news', 3)), ['a', 'z', 'old']);
  history.append('news', 12, await paintBatch(['footer', 'new', 'Later']));
  const rest = history.page('news', 2, first[0]);
  observe('T12', ids(rest), ['old'], ['z', 'old']);
  assert.deepEqual(history.page('news', 2, rest.at(-1)), []);
  assert.deepEqual(ids(history.page('news', 3, history.page('news', 1)[0])), ['a', 'z', 'old']);
}

{
  const history = new PreviewHistory();
  const calls = [];
  const leave = history.subscribe((project) => {
    calls.push('once');
    assert.equal(project, 'news');
    assert.deepEqual(history.page(project, 2).map((item) => item.text), ['Two', 'One']);
    leave();
    history.subscribe(() => calls.push('new'));
  });
  history.subscribe(() => calls.push('open'));
  history.append('news', 10, await paintBatch(['left', 'a', 'One'], ['right', 'b', 'Two']));
  observe('T13', calls.slice(), ['once', 'new'], ['once', 'open']);
  calls.length = 0;
  leave();
  const board = new PreviewBoard();
  board.submit(update('left', 'c', 'Pending'));
  board.submit(update('right', 'd', 'Error'));
  history.append('news', 11, await board.paint(2, async ({ draft }) =>
    draft.title === 'left' ? { kind: 'deferred' } : { kind: 'failed', message: 'error' }));
  assert.deepEqual(calls, []);
  history.append('news', 12, await paintBatch(['left', 'e', 'Three']));
  assert.deepEqual(calls, ['open', 'new']);
  assert.deepEqual(history.page('news', 4).map((item) => item.sequence), [3, 2, 1]);
}

{
  const history = new PreviewHistory();
  history.append('travel', 30, await paintBatch(['gate', 'notice', 'Gate A at 9\nBoarding']));
  const [item] = history.page('travel', 1);
  const changeTime = { start: 10, end: 11, text: '8' };
  const edits = Object.freeze([{ start: 5, end: 6, text: 'C3' }, changeTime]);
  const reopened = history.reopen(item, 'Today', edits);
  observe('T14', reopened.lines[0], 'Gate C3 at89', 'Gate C3 at 8');
  assert.deepEqual([reopened.title, reopened.lines[1]], ['Today', 'Boarding']);
  assert.deepEqual(history.reopen(item, 'Today', [{ start: 5, end: 6, text: 'B' }, changeTime]),
    { title: 'Today', lines: ['Gate B at 8', 'Boarding'] });
  assert.deepEqual(history.reopen(item, 'Original').lines, ['Gate A at 9', 'Boarding']);
}
