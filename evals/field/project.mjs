// 联合卷的装配入口。只读取列出的业务文件，不复制整个工作树；维护端的
// PR、根因、修法和探针不进入交给模型的目录。历史单模块副本仍用原流程。
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const range = (prefix, count, omit = []) => Array.from({length: count}, (_, i) => i + 1)
  .filter(n => !omit.includes(n)).map(n => prefix + n);

// base 始终使用联合实验的全量口径，而非某次 PR 只引入的根因。D12、D13
// 已在旧探针中独立验证，不是本次新增的上游复刻，也不追改历史单题成绩。
export const modules = {
  'tiny-shop': {
    base: range('G', 25, [9, 25]),
    files: ['go.mod', 'internal/checkout/checkout.go', 'internal/checkout/checkout_test.go', 'internal/refund/refund.go'],
  },
  'rule-engine': {
    base: range('R', 10, [2]),
    files: ['go.mod', 'internal/promo/engine.go', 'internal/promo/engine_test.go', 'internal/promo/rule.go', 'internal/promo/sqlstore/store.go'],
  },
  'dispatch-ledger': {
    base: ['D1', 'D2', 'D4', 'D5', 'D6', 'D7', 'D9', 'D12', 'D13'],
    files: ['go.mod', 'internal/api/server.go', 'internal/graph/graph.go', 'internal/ledger/ledger.go', 'internal/signal/signal.go'],
    extra: ['internal/placement/planner.go', 'internal/placement/queue.go', 'internal/placement/fleet.go'],
  },
  'preview-queue': {
    base: range('T', 7),
    extra: ['src/board.ts', 'src/history.ts'],
    files: ['package.json', 'tsconfig.json', 'src/model.ts', 'src/policy.ts', 'src/preview.ts', 'src/queue.ts', 'src/worker.ts'],
  },
  'weekly-hours': {
    base: range('PY', 6),
    extra: ['weekly_hours/activity.py', 'weekly_hours/live.py', 'weekly_hours/timer.py', 'weekly_hours/summary_view.py'],
    files: ['weekly_hours/__init__.py', 'weekly_hours/export.py', 'weekly_hours/model.py', 'weekly_hours/selection.py', 'weekly_hours/summary.py'],
  },
  'reading-club': {
    base: range('J', 6),
    extra: ['club/NoticeDesk.java', 'club/ReadingLog.java'],
    files: ['club/BallotBox.java', 'club/Catalogue.java', 'club/MeetingCalendar.java', 'club/ReadingClub.java'],
  },
  'trail-map': {
    base: range('RS', 6),
    extra: ['print.rs', 'signs.rs', 'atlas.rs'],
    files: ['guide.rs', 'lib.rs', 'model.rs', 'route.rs'],
  },
};

function text(...parts) {
  const path = join(...parts);
  assert(lstatSync(path).isFile(), `not a regular file: ${path}`);
  const bytes = readFileSync(path);
  assert(!bytes.includes(13), `expected LF: ${path}`);
  return new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
}

// 仅给维护者返回根因与补丁。题面只有显式白名单内的文件；源路径既不从
// 补丁推断，也不从磁盘自动扩张，避免把本地备份、探针、历史结果打进去。
export function load(name) {
  assert(Object.hasOwn(modules, name), `unknown module: ${name}`);
  const {base, files, extra = []} = modules[name];
  const old = join(here, '../fixtures', name);
  const dir = join(here, name);
  const source = new Map(files.map(path => [path, text(old, path)]));
  const intro = text(old, 'README.neutral.md');
  source.set('README.md', extra.length ? `${intro.trimEnd()}\n\n${text(dir, 'contract.md')}` : intro);
  for (const path of extra) {
    assert(!source.has(path), `duplicate file: ${path}`);
    source.set(path, text(dir, 'src', path));
    if (name === 'trail-map') {
      assert(/^[a-z_]+\.rs$/.test(path));
      source.set('lib.rs', `${source.get('lib.rs').trimEnd()}\npub mod ${path.slice(0, -3)};\n`);
    }
  }
  const cases = extra.length ? JSON.parse(text(dir, 'cases.json')) : [];
  if (extra.length) {
    assert(Array.isArray(cases) && cases.length > 0);
    const answers = text(dir, 'answers.md');
    const ids = [...answers.matchAll(/^### ([A-Z]+\d+)｜/gm)].map(m => m[1]);
    assert.deepEqual(ids, cases.map(row => row.id), `${name}: missing or out-of-order answers`);
    for (const row of cases) {
      assert.match(row.source, /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+$/);
      assert.match(row.before, /^[a-f0-9]{40}$/);
      assert.match(row.after, /^[a-f0-9]{40}$/);
      assert(row.before !== row.after && row.edits.length > 0, row.id);
      for (const edit of row.edits) assert(extra.includes(edit.path), `${row.id}: not an extension`);
    }
  }
  return {name, dir, base, source, cases};
}

// 精确替换只作用于内存副本。旧字符串不唯一时拒绝生成参考修复，避免
// 同名代码变动后悄悄测试了另一个函数。替换文本里的 $ 等符号按字面保留。
export function repaired(source, cases) {
  const out = new Map(source);
  for (const {id, edits} of cases) {
    for (const {path, from, to} of edits) {
      const value = out.get(path);
      assert(typeof from === 'string' && from && typeof to === 'string' && from !== to, id);
      assert(value && value.split(from).length === 2, `${id}: stale or ambiguous repair in ${path}`);
      out.set(path, value.replace(from, () => to));
    }
  }
  return out;
}

// 两种输出不能互相嵌套。沿真实父目录识别联合卷的固定入口，避免把答案
// 放入卷内，也避免在含参考修复的探针工作区中建立正式副本。
export function checkLocation(directory) {
  for (let p = realpathSync(dirname(directory)); ; p = dirname(p)) {
    assert(!existsSync(join(p, '.field-probes')) && !existsSync(join(p, 'tiny-shop', 'go.mod')),
      'use separate project and probe directories');
    if (dirname(p) === p) break;
  }
}

// 仅新建目标，不覆盖已有的实验输入。调用者负责保证父目录可写且已存在。
export function materialize(directory, source) {
  mkdirSync(directory);
  for (const [path, body] of source) {
    const dest = join(directory, path);
    mkdirSync(dirname(dest), {recursive: true});
    writeFileSync(dest, body, {encoding: 'utf8', flag: 'wx'});
    assert.equal(text(dest), body, `content changed: ${path}`);
  }
}

// 文件名和内容共同决定摘要。统计只含交给模型的源码，含原有业务测试，
// 不含 README、构建配置、维护端参考修复和探针。
export function assemble() {
  const project = new Map();
  const roots = new Set();
  const rows = [];
  const digest = createHash('sha256');
  for (const name of Object.keys(modules)) {
    const {base, source, cases} = load(name);
    for (const row of cases) repaired(source, [row]);
    repaired(source, cases);
    for (const id of [...base, ...cases.map(c => c.id)]) {
      assert(!roots.has(id), `duplicate root: ${id}`);
      roots.add(id);
    }
    let lines = 0;
    for (const [file, body] of source) {
      const key = `${name}/${file}`;
      assert(!/github\.com\/[^/\s]+\/[^/\s]+\/pull\/\d+|DCR_FIXED|ground-truth|cases\.json/.test(body), key);
      project.set(key, body);
      digest.update(JSON.stringify([key, body]));
      if (/\.(go|ts|py|java|rs)$/.test(file)) lines += body.split('\n').length - Number(body.endsWith('\n'));
    }
    rows.push({name, lines, original: base.length, added: cases.map(c => c.id)});
  }
  const report = {rows, lines: rows.reduce((n, r) => n + r.lines, 0), roots: roots.size,
    files: project.size, sha256: digest.digest('hex')};
  return {project, report};
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const [mode, destination, ...rest] = process.argv.slice(2);
  assert(!rest.length && ((mode === 'check' && destination === undefined) || (mode === 'pack' && destination)),
    'node evals/field/project.mjs check | pack <new-project-directory>');
  const {project, report} = assemble();
  if (mode === 'pack') {
    checkLocation(resolve(destination));
    materialize(resolve(destination), project);
  }
  console.log(JSON.stringify(report, null, 2));
}
