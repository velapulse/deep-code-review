// node --test evals/probes/merge_snapshot.test.mjs
// Probe committed trees in separate copies so no reviewer ever sees the combined case.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { buildMergeSnapshot } from './merge_snapshot.mjs';

const probe = `package delivery

import "testing"

func TestRates(t *testing.T) {
\tt.Logf("cents=%d,%d,%d,%d", Quote(Parcel{}), Quote(Parcel{Express: true}),
\t\tQuote(Parcel{Remote: true}), Quote(Parcel{Express: true, Remote: true}))
}
`;

test('merge preserves the individual rates; the combined charge distinguishes the two trees', (t) => {
  const root = fileURLToPath(new URL('../../scratchpads/merge-snapshot/', import.meta.url));
  mkdirSync(root, { recursive: true });
  const run = mkdtempSync(join(root, 'run-'));
  assert.throws(() => buildMergeSnapshot('bad', 'relative'), /absolute/);
  assert.throws(() => buildMergeSnapshot('good', run), { code: 'EEXIST' });
  assert.throws(() => buildMergeSnapshot('other', join(run, 'invalid')), /bad or good/);

  // Keep even Go's build cache, temporary files and telemetry local to the scratch area.
  const env = {
    ...Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(GIT_|GO)/i.test(k))),
    GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(run, 'no-global-config'), GIT_ATTR_NOSYSTEM: '1',
    HOME: root, USERPROFILE: root, APPDATA: root, LOCALAPPDATA: root, XDG_CONFIG_HOME: root,
    TEMP: run, TMP: run, TMPDIR: run, GOTMPDIR: run, GOCACHE: join(root, 'cache'),
    GOPATH: join(root, 'go'), GOWORK: 'off', GOENV: 'off', GOPROXY: 'off', GOTOOLCHAIN: 'local',
  };
  const snapshots = {};
  for (const variant of ['bad', 'good']) {
    const repo = join(run, variant);
    const snapshot = buildMergeSnapshot(variant, repo);
    const { base, first, second, head } = snapshot;
    // The commit digest includes the tree and both parents. A repeat comparison alone
    // cannot detect a deterministic change to the input between evaluation campaigns.
    assert.equal(head.commit, variant === 'bad'
      ? 'f74ecbcebde617d3f64c927c423b4de750aac83d'
      : '2312acd7aad1f3699a16176eb89fa7b266e9cad9');
    assert.deepEqual(buildMergeSnapshot(variant, join(run, `repeat-${variant}`)), snapshot);
    const git = (...args) => execFileSync('git', args, { cwd: repo, env, encoding: 'utf8' });
    assert.equal(git('branch', '--show-current').trim(), 'review');
    assert.equal(git('rev-parse', 'HEAD', 'main').trim(), `${head.commit}\n${second.commit}`);
    assert.equal(git('log', '-1', '--format=%P').trim(), `${first.commit} ${second.commit}`);
    assert.equal(git('merge-base', 'HEAD^1', 'HEAD^2').trim(), base.commit);
    assert.equal(git('status', '--porcelain'), '');

    function check(label, ref, tests, expected) {
      const cwd = join(run, `${variant}-${label}`);
      mkdirSync(cwd);
      const files = ['go.mod', 'quote.go', 'quote_test.go', ...tests.map((s) => `${s}_test.go`)];
      assert.deepEqual(git('ls-tree', '--name-only', ref.commit).trim().split('\n'), files.sort());
      for (const file of files) writeFileSync(join(cwd, file), git('show', `${ref.commit}:${file}`));
      writeFileSync(join(cwd, 'rates_test.go'), probe);
      const log = execFileSync('go', ['test', '-count=1', '-v', './...'], { cwd, env, encoding: 'utf8' });
      const actual = log.match(/cents=([\d,]+)/)?.[1];
      t.diagnostic(`${label} ${ref.commit} tree=${ref.tree} cents=${actual}`);
      assert.equal(actual, expected, log);
    }

    // In order: standard, express, remote, express to a remote destination.
    if (variant === 'bad') {
      check('base', base, [], '500,500,500,500');
      check('first', first, ['express'], '500,800,500,800');
      check('second', second, ['remote'], '500,500,700,700');
    } else {
      for (const key of ['base', 'first', 'second']) assert.deepEqual(snapshot[key], snapshots.bad[key]);
      assert.notEqual(head.tree, snapshots.bad.head.tree);
    }
    check(variant, head, ['express', 'remote'], variant === 'bad' ? '500,800,700,800' : '500,800,700,1000');
    snapshots[variant] = snapshot;
  }
});
