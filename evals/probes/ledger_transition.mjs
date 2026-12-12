// Maintainer-only #28 pair, outside the #35 matrix. Give a reviewer only one new repository.
// node evals/probes/ledger_transition.mjs <bad|good> <absolute-new-directory>
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createProbeRepo } from './probe_repo.mjs';

const fixture = new URL('../fixtures/dispatch-ledger/', import.meta.url);
const ledger = 'internal/ledger/ledger.go';
const read = (name) => readFileSync(new URL(name, fixture), 'utf8');

// The original fixture already exhibits D1. Repair just Fail on main, then make
// the same value-assignment refactor on each branch, varying only what it carries over.
function sources(variant) {
  const source = read(ledger);
  const original = '\tt.Claimed = 0\n\tt.State = "Pending"\n\tt.Generation++';
  if (source.split(original).length !== 2) throw new Error('Expected one original Fail transition');
  const fixed = '\tt.Claimed = 0\n\tt.Worker = ""\n\tt.State = "Pending"\n\tt.Generation++';
  const next = [
    '\t*t = Task{',
    '\t\tID:         t.ID,',
    '\t\tState:      "Pending",',
    ...(variant === 'bad' ? ['\t\tWorker:     t.Worker,'] : []),
    '\t\tGeneration: t.Generation + 1,',
    '\t}',
  ].join('\n');
  return { base: source.replace(original, fixed), head: source.replace(original, next) };
}

/** Create exactly one two-commit repository. Never reuse or clean up a caller's path. */
export function buildLedgerTransition(variant, directory) {
  if (!['bad', 'good'].includes(variant)) throw new Error('Expected bad or good');
  const source = sources(variant);
  const { git, commit } = createProbeRepo(directory);

  mkdirSync(join(directory, 'internal', 'ledger'), { recursive: true });
  // This isolated diff contains only the ledger. Do not advertise the absent graph/API packages.
  const neutral = read('README.neutral.md').split('## 结构')[0].replace(/^- 校验结论[\s\S]*?(?=^- 账本只在)/m, '');
  writeFileSync(join(directory, 'README.md'), neutral.trimEnd() + '\n');
  writeFileSync(join(directory, 'go.mod'), read('go.mod'));
  writeFileSync(join(directory, ledger), source.base);
  const base = commit('2026-01-01T00:00:00Z', 'Add the in-memory dispatch ledger', 'README.md', 'go.mod', ledger);
  git('switch', '-q', '-c', 'refactor/ledger');
  writeFileSync(join(directory, ledger), source.head);
  const head = commit('2026-01-02T00:00:00Z', 'ledger: group retry state updates', ledger);
  return { base, head };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 4) throw new Error('Usage: ledger_transition.mjs <bad|good> <absolute-new-directory>');
  console.log(JSON.stringify(buildLedgerTransition(process.argv[2], process.argv[3])));
}
