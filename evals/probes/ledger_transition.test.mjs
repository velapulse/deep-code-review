// Maintainer only: node --test evals/probes/ledger_transition.test.mjs
// A pass verifies the inputs and observations, not a reviewer's performance.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildLedgerTransition } from './ledger_transition.mjs';

const scratch = fileURLToPath(new URL('../../scratchpads/ledger-transition/', import.meta.url));
mkdirSync(scratch, { recursive: true });
const run = mkdtempSync(join(scratch, 'run-'));
const ledger = 'internal/ledger/ledger.go';
const commits = {
  base: 'd89487ea40297315aa2e73e6bb5de6bfa7c0fdfc',
  bad: 'f0b5af8bee5875bfa63624f3209e71d55dc3ad2c',
  good: '6dbc6eae8018db2123d8614b64a1d4324ddfc1b4',
};

test('reject ambiguous input and refuse even an empty existing directory', () => {
  const dir = join(run, 'empty');
  assert.throws(() => buildLedgerTransition('other', dir), /bad or good/);
  assert.throws(() => buildLedgerTransition('bad', 'relative'), /absolute/);
  mkdirSync(dir);
  assert.throws(() => buildLedgerTransition('good', dir), { code: 'EEXIST' });
  assert.deepEqual(readdirSync(dir), []);
});

// This program uses only the public ledger API. Each exit gets a fresh task and a
// different, fully provisioned destination worker, so capacity cannot mask a stale binding.
const probe = `package main

import (
    "encoding/json"
    "os"
    "example.com/dispatch-ledger/internal/ledger"
)

func must(err error) {
    if err != nil { panic(err) }
}

func main() {
    for _, finish := range []func(*ledger.Ledger, string) error{(*ledger.Ledger).Fail, (*ledger.Ledger).Done} {
        l := ledger.NewLedger()
        l.Register("t")
        l.SetCapacity("w1", 10)
        l.SetCapacity("w2", 10)
        must(l.Bind("t", "w1", 4))
        must(finish(l, "t"))
        before, released := l.Snapshot()
        n := l.Sweep([]string{"w2"}, 4)
        after, remaining := l.Snapshot()
        must(json.NewEncoder(os.Stdout).Encode([]any{before["t"], released, n, after["t"], remaining}))
    }
}
`;

// Read the committed blobs, including main, without switching branches or putting the
// probe, build cache or its results in either of the two review repositories.
function observe(git, ref) {
  const cwd = join(run, 'probe');
  mkdirSync(join(cwd, 'internal/ledger'), { recursive: true });
  for (const path of ['go.mod', ledger]) writeFileSync(join(cwd, path), git('show', `${ref}:${path}`));
  writeFileSync(join(cwd, 'main.go'), probe);
  const env = {
    ...process.env, HOME: run, APPDATA: run, LOCALAPPDATA: run, XDG_CONFIG_HOME: run,
    TMP: run, TEMP: run, TMPDIR: run, GOTMPDIR: run, GOCACHE: join(scratch, 'cache'), GOPATH: join(run, 'go'),
    GOENV: 'off', GOWORK: 'off', GOTOOLCHAIN: 'local', GOPROXY: 'off', GOFLAGS: '',
  };
  const output = execFileSync('go', ['run', '-buildvcs=false', '.'], { cwd, env, encoding: 'utf8' });
  return output.trim().split(/\r?\n/).map((line) => JSON.parse(line));
}

test('only the regressed HEAD skips rebinding after Fail; Done always rebinds', (t) => {
  const pending = { ID: 't', State: 'Pending', Worker: '', Claimed: 0, Generation: 2 };
  const stuck = { ...pending, Worker: 'w1' };
  const bound = { ID: 't', State: 'Bound', Worker: 'w2', Claimed: 4, Generation: 3 };
  const full = { w1: 10, w2: 10 };
  const rebound = [pending, full, 1, bound, { w1: 10, w2: 6 }];
  const skipped = [stuck, full, 0, stuck, full];

  for (const [variant, folder] of [['bad', 'a'], ['good', 'b']]) {
    const cwd = join(run, folder);
    const { base, head } = buildLedgerTransition(variant, cwd);
    const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8' });
    assert.equal(base.commit, commits.base);
    assert.equal(head.commit, commits[variant]);
    assert.equal(git('config', '--local', 'user.name').trim(), 'Luo-root');
    assert.equal(git('config', '--local', 'user.email').trim(), '185462884+Luo-root@users.noreply.github.com');
    assert.equal(git('branch', '--show-current').trim(), 'refactor/ledger');
    assert.equal(git('for-each-ref', '--format=%(refname) %(objectname)').trim(),
      `refs/heads/main ${base.commit}\nrefs/heads/refactor/ledger ${head.commit}`);
    assert.equal(git('rev-list', '--count', '--all').trim(), '2');
    assert.equal(git('diff', '--name-only', 'main...HEAD').trim(), ledger);
    assert.equal(git('ls-tree', '-r', '--name-only', 'HEAD').trim(), `README.md\ngo.mod\n${ledger}`);
    if (variant === 'bad') assert.deepEqual(observe(git, 'main'), [rebound, rebound], 'base');
    const actual = observe(git, 'HEAD');
    assert.deepEqual(actual, [variant === 'bad' ? skipped : rebound, rebound], variant);
    t.diagnostic(`${variant} Sweep: Fail=${actual[0][2]}, Done=${actual[1][2]}`);
    assert.equal(git('status', '--porcelain', '--ignored'), '');
  }
});
