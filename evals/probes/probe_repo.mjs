// Shared plumbing for synthetic Git histories. Only the newly created leaf is writable;
// neither the maintainer's repository nor a pre-existing sample should receive a commit.
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { isAbsolute, join, parse } from 'node:path';

/** Open a new main branch with deterministic Git inputs and no inherited index or hooks. */
export function createProbeRepo(directory) {
  if (typeof directory !== 'string' || !isAbsolute(directory) ||
      (process.platform === 'win32' && parse(directory).root.length === 1)) {
    throw new Error('Expected an absolute destination with an existing parent');
  }
  mkdirSync(directory); // No recursive creation: rejects even an empty existing directory.
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^GIT_/i.test(key)));
  env.GIT_CONFIG_NOSYSTEM = env.GIT_ATTR_NOSYSTEM = '1';
  // A path known not to exist works on Git for Windows too, unlike Node's devNull path.
  env.GIT_CONFIG_GLOBAL = join(directory, '.git', 'no-global-config');
  const git = (...args) => execFileSync('git', ['-c', `core.attributesFile=${env.GIT_CONFIG_GLOBAL}`, ...args], {
    cwd: directory, env, encoding: 'utf8',
  }).trim();
  git('init', '-q', '--template=', '--object-format=sha1', '-b', 'main');
  const name = 'Luo-root', email = '185462884+Luo-root@users.noreply.github.com';
  git('config', '--local', 'user.name', name);
  git('config', '--local', 'user.email', email);
  git('config', '--local', 'core.autocrlf', 'false');

  // Stage only the requested paths. During a merge the non-conflicting parent changes
  // are already in the index, so this also preserves their tests.
  function commit(date, message, ...files) {
    env.GIT_AUTHOR_DATE = env.GIT_COMMITTER_DATE = date;
    const identity = `${name} <${email}>`;
    for (const role of ['AUTHOR', 'COMMITTER']) {
      if (!git('var', `GIT_${role}_IDENT`).startsWith(identity + ' ')) throw new Error(`Unexpected ${role}`);
    }
    git('add', '-f', '--', ...files);
    git('commit', '-q', '-m', message);
    const [tree, hash, author, committer] = git('log', '-1', '--format=%T%n%H%n%an <%ae>%n%cn <%ce>').split('\n');
    if (author !== identity || committer !== identity) throw new Error('Unexpected commit identity');
    return { tree, commit: hash };
  }
  return { git, commit };
}
