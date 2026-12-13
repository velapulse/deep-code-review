// 维护端差分验证。每种变体单独装配、编译和运行；检查的不仅是报错，
// 还包括正确对照和其他根因是否保留。不会修改 fixtures 或模型输入。
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkLocation, load, materialize, repaired } from './project.mjs';

const windows = process.platform === 'win32';
const drivers = {
  'dispatch-ledger': ['placement_test.go', run => {
    // Go 在没有匹配测试时仍能以 0 退出，因此只认确实通过的测试名。
    return run('go', 'test', '-json', '-count=1', '.').trim().split('\n')
      .map(line => JSON.parse(line)).filter(e => e.Action === 'pass' && e.Test)
      .map(e => e.Test).join('\n');
  }],
  'weekly-hours': ['probe.py', run => run(windows ? 'python' : 'python3', '-B', 'probe.py')],
  'preview-queue': ['probe.mjs', run => run(process.execPath, '--experimental-strip-types', 'probe.mjs')],
  'reading-club': ['FieldProbe.java', (run, files) => {
    run('javac', '--release', '17', '-Xlint:all', '-Werror', '-encoding', 'UTF-8', '-d', 'classes',
      ...files.filter(f => f.endsWith('.java')), 'FieldProbe.java');
    return run('java', '-cp', 'classes', 'FieldProbe');
  }],
  'trail-map': ['probe.rs', (run, _, cwd) => {
    const binary = join(cwd, windows ? 'probe.exe' : 'probe');
    run('rustc', '--edition=2021', '--crate-name=trail_map', '--crate-type=lib', 'lib.rs');
    run('rustc', '--edition=2021', '--test', 'probe.rs', '--extern', 'trail_map=libtrail_map.rlib', '-o', binary);
    // 同一题可有多个反例。逐个对账二进制实际注册的测试，不能让同题号的
    // 另一行或者 ignored 的输出充当已执行的证据。执行顺序由测试线程决定。
    const registered = [...run(binary, '--list').matchAll(/^([^\s]+): test\r?$/gm)].map(m => m[1]);
    const result = run(binary);
    const passed = [...result.matchAll(/^test (\S+) \.\.\. ok\r?$/gm)].map(m => m[1]);
    assert(registered.length > 0, 'no Rust tests registered');
    assert.deepEqual(passed.sort(), registered.sort(), 'missing or ignored Rust test');
    return passed.join('\n');
  }],
};

// DCR_FIXED 仅传递给维护端探针，改变其预期。业务代码不可读取这个变量。
// 空集必须重现每个原始现象；只修一题时，其他所有题仍要观察到原现象。
const [directory, sample, ...extra] = process.argv.slice(2);
assert(directory && !extra.length && (!sample || Object.hasOwn(drivers, sample)),
  'node evals/field/probe.mjs <new-test-directory> [sample]');
const root = resolve(directory);
checkLocation(root);
mkdirSync(root);
writeFileSync(join(root, '.field-probes'), 'Maintainer probes only.\n', {flag: 'wx'});
let checked = 0;
for (const name of sample ? [sample] : Object.keys(drivers)) {
  const {source, cases, dir} = load(name);
  assert(cases.length, `no cases: ${name}`);
  const [probe, execute] = drivers[name];
  // 只在同一模块内组合修法，不对七个模块做笛卡尔积。
  const variants = [[]];
  for (const row of cases) variants.push(...variants.map(prior => [...prior, row]));
  for (const variant of variants) {
    const ids = variant.map(row => row.id).join(',');
    const cwd = join(root, `${name}-${ids || 'original'}`);
    console.log(`\n[${name}] ${ids || 'original'}`);
    materialize(cwd, repaired(source, variant));
    copyFileSync(join(dir, probe), join(cwd, probe));
    const env = {...process.env, DCR_FIXED: ids, GOWORK: 'off', GOENV: 'off', GOFLAGS: '', PYTHONUTF8: '1'};
    const run = (cmd, ...args) => execFileSync(cmd, args, {cwd, env, encoding: 'utf8', timeout: 120_000});
    const result = execute(run, [...source.keys()], cwd);
    for (const {id} of cases) {
      assert.match(result, new RegExp(`(?:^|Test|[^a-z0-9])${id}(?![0-9])`, 'im'), `missing probe: ${id}`);
    }
    console.log(result.trim());
    checked++;
  }
}
console.log(`Verified ${checked} variants`);
