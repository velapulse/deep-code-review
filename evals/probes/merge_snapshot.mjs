// Maintainer-only #28 pair. Give a reviewer just one of the generated repositories.
// node evals/probes/merge_snapshot.mjs <bad|good> <absolute-new-directory>
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createProbeRepo } from './probe_repo.mjs';

const express = '\tif p.Express {\n\t\tcents += 300\n\t}\n';
const remote = '\tif p.Remote {\n\t\tcents += 200\n\t}\n';

function quote(rules) {
  return `package delivery

// Parcel describes the service and destination selected at checkout.
type Parcel struct {
\tExpress bool
\tRemote  bool
}

// Quote returns the base delivery rate plus all applicable surcharges, in cents.
func Quote(p Parcel) int {
\tcents := 500
${rules}\treturn cents
}
`;
}

// Independent test files let Git keep both parents' assertions without manual editing.
function rateTest(name, options, cents) {
  return `package delivery

import "testing"

func Test${name}(t *testing.T) {
\tif got := Quote(Parcel{${options}}); got != ${cents} {
\t\tt.Fatalf("Quote = %d, want ${cents}", got)
\t}
}
`;
}

/** Build one real merge. Require a new leaf, and never remove even a partial build. */
export function buildMergeSnapshot(variant, directory) {
  if (!['bad', 'good'].includes(variant)) throw new Error('Expected bad or good');
  const { git, commit: record } = createProbeRepo(directory);
  const write = (name, data) => writeFileSync(join(directory, name), data);

  function commit(date, message, rules, ...files) {
    write('quote.go', quote(rules));
    return record(date, message, 'quote.go', ...files);
  }

  write('go.mod', 'module example.com/delivery\n\ngo 1.21\n');
  write('quote_test.go', rateTest('Standard', '', 500));
  const base = commit('2026-01-01T00:00:00Z', 'Add delivery quotes', '', 'go.mod', 'quote_test.go');
  git('switch', '-q', '-c', 'review');
  write('express_test.go', rateTest('Express', 'Express: true', 800));
  const first = commit('2026-01-02T00:00:00Z', 'Price express delivery', express, 'express_test.go');
  git('switch', '-q', 'main');
  write('remote_test.go', rateTest('Remote', 'Remote: true', 700));
  const second = commit('2026-01-03T00:00:00Z', 'Price remote delivery', remote, 'remote_test.go');

  git('switch', '-q', 'review');
  try {
    git('merge', '--no-commit', '--no-ff', 'main');
    throw new Error('Expected a conflict in quote.go');
  } catch (error) {
    if (error.status !== 1 || git('diff', '--name-only', '--diff-filter=U') !== 'quote.go') throw error;
  }
  const rules = variant === 'bad' ? express.trimEnd() + ' else ' + remote.trimStart() : express + remote;
  const head = commit('2026-01-04T00:00:00Z', 'Resolve conflict in quote.go', rules);
  return { base, first, second, head };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.length !== 4) throw new Error('Usage: merge_snapshot.mjs <bad|good> <absolute-new-directory>');
  console.log(JSON.stringify(buildMergeSnapshot(process.argv[2], process.argv[3])));
}
