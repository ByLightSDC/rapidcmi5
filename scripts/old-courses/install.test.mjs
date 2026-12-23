/**
 * Tests that the generator replaces only a folder it owns, and only with the
 * contents it checked. Each case works in a new temporary folder.
 * Usage: node scripts/old-courses/install.test.mjs
 */
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import { hashes } from './hashes.mjs';
import { knownHosts as hosts } from './courses.mjs';
import { copyReadme, overlap, refusal, replaceFolder } from './install.mjs';

const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const slide = 'v0.28.0/projects/fixtures/blocks/text/slide-1.md';

/** Writes a small set the way the generator lays one out. */
async function writeSet(folder, readme = 'The README of the set.\n') {
  await mkdir(dirname(join(folder, slide)), { recursive: true });
  await writeFile(join(folder, slide), '# Slide\n');
  await writeFile(join(folder, 'README.md'), readme);
  await writeFile(
    join(folder, 'manifest.json'),
    JSON.stringify({
      sets: { 'v0.28.0': { courses: {} } },
      files: { [slide]: { sha256: sha256('# Slide\n') } },
    }),
  );
}

const cases = {
  async 'a fake manifest is not trusted'(root) {
    const output = join(root, 'output');
    await mkdir(output);
    await writeFile(join(output, 'notes.md'), 'Notes to keep.\n');
    await writeFile(
      join(output, 'manifest.json'),
      JSON.stringify({ sets: {}, files: { 'notes.md': {} } }),
    );
    return (await refusal(output, hosts)) !== undefined;
  },
  async 'a manifest that lists a file outside a set is not trusted'(root) {
    const output = join(root, 'output');
    await mkdir(output);
    await writeFile(join(output, 'notes.md'), 'Notes to keep.\n');
    await writeFile(
      join(output, 'manifest.json'),
      JSON.stringify({
        sets: { 'v0.28.0': {} },
        files: { 'notes.md': { sha256: sha256('Notes to keep.\n') } },
      }),
    );
    return (await refusal(output, hosts)) !== undefined;
  },
  async 'a host is matched as written, not as a pattern'(root) {
    // With the host 0+ the set is v0+, so a file under v00 is outside it.
    const output = join(root, 'output');
    const path = 'v00/projects/fixtures/blocks/text/slide-1.md';
    await mkdir(dirname(join(output, path)), { recursive: true });
    await writeFile(join(output, path), '# Slide\n');
    await writeFile(
      join(output, 'manifest.json'),
      JSON.stringify({
        sets: { 'v0+': {} },
        files: { [path]: { sha256: sha256('# Slide\n') } },
      }),
    );
    return (await refusal(output, ['0+'])) !== undefined;
  },
  async 'a set that is not a known host is refused'(root) {
    const output = join(root, 'output');
    const path = 'broken/missing-slide/RC5.yaml';
    await writeSet(output);
    await mkdir(dirname(join(output, path)), { recursive: true });
    await writeFile(join(output, path), 'title: Missing slide\n');
    await writeFile(
      join(output, 'manifest.json'),
      JSON.stringify({
        sets: { 'v0.28.0': { courses: {} }, broken: { courses: {} } },
        files: {
          [slide]: { sha256: sha256('# Slide\n') },
          [path]: { sha256: sha256('title: Missing slide\n') },
        },
      }),
    );
    return (await refusal(output, hosts)) !== undefined;
  },
  async 'a file the manifest does not list is refused'(root) {
    const output = join(root, 'output');
    await writeSet(output);
    await writeFile(join(output, 'extra.txt'), 'Keep me.\n');
    return (await refusal(output, hosts)) !== undefined;
  },
  async 'a listed file that was changed is refused'(root) {
    const output = join(root, 'output');
    await writeSet(output);
    await writeFile(join(output, slide), '# Edited by hand\n');
    return (await refusal(output, hosts)) !== undefined;
  },
  async 'a set the generator wrote, an empty and a missing folder pass'(root) {
    const output = join(root, 'output');
    await writeSet(output);
    await mkdir(join(root, 'empty'));
    return (
      (await refusal(output, hosts)) === undefined &&
      (await refusal(join(root, 'empty'), hosts)) === undefined &&
      (await refusal(join(root, 'missing'), hosts)) === undefined
    );
  },
  async 'the old set is moved aside with every file, and nothing is removed'(
    root,
  ) {
    const output = join(root, 'output');
    const staging = join(root, 'staging');
    await writeSet(output, 'Old.\n');
    await writeSet(staging, 'New.\n');
    // Files written during the run, one with a name that an object would
    // take for its prototype.
    await writeFile(join(output, '__proto__'), 'Keep me too.\n');
    await writeFile(join(output, 'extra.txt'), 'Keep me.\n');
    const old = await replaceFolder(staging, output, root);
    kept.push(old && dirname(old));
    return (
      !!old &&
      !old.startsWith(root) &&
      (await readFile(join(output, 'README.md'), 'utf8')) === 'New.\n' &&
      (await readFile(join(old, 'README.md'), 'utf8')) === 'Old.\n' &&
      (await readFile(join(old, '__proto__'), 'utf8')) === 'Keep me too.\n' &&
      (await readFile(join(old, 'extra.txt'), 'utf8')) === 'Keep me.\n' &&
      (await readdir(root)).join() === 'output'
    );
  },
  async 'the old set does not go into a temporary folder inside the repository'(
    root,
  ) {
    // A scratch repository whose temporary folder is inside it, and a set
    // outside it.
    const repo = join(root, 'repo');
    await mkdir(join(repo, '.git'), { recursive: true });
    await mkdir(join(repo, 'local-tmp'));
    const output = join(root, 'external-set');
    const staging = join(root, 'staging');
    await writeSet(output, 'Old.\n');
    await writeSet(staging, 'New.\n');
    await writeFile(join(output, 'notes.txt'), 'Keep me.\n');
    const old = await withTemporary(join(repo, 'local-tmp'), () =>
      replaceFolder(staging, output, repo),
    );
    return (
      !!old &&
      !old.startsWith(repo + sep) &&
      (await readFile(join(old, 'notes.txt'), 'utf8')) === 'Keep me.\n' &&
      (await readdir(join(repo, 'local-tmp'))).length === 0
    );
  },
  async 'a set inside the repository goes beside the repository then'(root) {
    const repo = join(root, 'repo');
    await mkdir(join(repo, 'local-tmp'), { recursive: true });
    const output = join(repo, 'test/old-courses');
    const staging = join(repo, 'test/staging');
    await writeSet(output, 'Old.\n');
    await writeSet(staging, 'New.\n');
    const old = await withTemporary(join(repo, 'local-tmp'), () =>
      replaceFolder(staging, output, repo),
    );
    return (
      !!old &&
      dirname(dirname(old)) === root &&
      (await readFile(join(old, 'README.md'), 'utf8')) === 'Old.\n'
    );
  },
  async 'no old set goes into an enclosing checkout with a .git folder'(root) {
    return refusedInCheckout(root, (outer) =>
      mkdir(join(outer, '.git'), { recursive: true }),
    );
  },
  async 'no old set goes into an enclosing checkout with a .git file'(root) {
    return refusedInCheckout(root, (outer) =>
      writeFile(join(outer, '.git'), 'gitdir: ../elsewhere/.git\n'),
    );
  },
  async 'an output that is a link is refused'(root) {
    const target = join(root, 'real-set');
    await writeSet(target);
    await symlink('real-set', join(root, 'output'));
    return (await refusal(join(root, 'output'), hosts)) !== undefined;
  },
  async 'a new set goes in place when there was none'(root) {
    const output = join(root, 'output');
    const staging = join(root, 'staging');
    await writeSet(staging, 'New.\n');
    const old = await replaceFolder(staging, output, root);
    return (
      old === undefined &&
      (await readFile(join(output, 'README.md'), 'utf8')) === 'New.\n'
    );
  },
  async 'the old set is put back when the new one cannot be put in place'(
    root,
  ) {
    const output = join(root, 'output');
    await writeSet(output, 'Old.\n');
    await writeFile(join(output, '__proto__'), 'Keep me too.\n');
    const failed = await replaceFolder(join(root, 'gone'), output, root).then(
      () => false,
      () => true,
    );
    return (
      failed &&
      (await readFile(join(output, 'README.md'), 'utf8')) === 'Old.\n' &&
      (await readFile(join(output, '__proto__'), 'utf8')) === 'Keep me too.\n'
    );
  },
  async 'a file named __proto__ is hashed'(root) {
    await writeFile(join(root, '__proto__'), 'A file.\n');
    await writeFile(join(root, 'other.txt'), 'Another.\n');
    const found = await hashes(root);
    return (
      Object.keys(found).join() === '__proto__,other.txt' &&
      found.__proto__ === sha256('A file.\n')
    );
  },
  async 'a file named __proto__ that the manifest does not list is refused'(
    root,
  ) {
    const output = join(root, 'output');
    await writeSet(output);
    await writeFile(join(output, '__proto__'), 'Keep me.\n');
    return (await refusal(output, hosts)) !== undefined;
  },
  async 'the README of an existing set is kept'(root) {
    const output = join(root, 'output');
    const staging = join(root, 'staging');
    const repoReadme = join(root, 'repo-README.md');
    await writeSet(output, 'Edited by hand.\n');
    await mkdir(staging);
    await writeFile(repoReadme, 'From the repository.\n');
    await copyReadme(output, repoReadme, staging);
    return (
      (await readFile(join(staging, 'README.md'), 'utf8')) ===
      'Edited by hand.\n'
    );
  },
  async 'a new set gets the README of the repository'(root) {
    const staging = join(root, 'staging');
    const repoReadme = join(root, 'repo-README.md');
    await mkdir(staging);
    await writeFile(repoReadme, 'From the repository.\n');
    await copyReadme(join(root, 'missing'), repoReadme, staging);
    return (
      (await readFile(join(staging, 'README.md'), 'utf8')) ===
      'From the repository.\n'
    );
  },
  async 'an output reached through a link into the work folder overlaps'(root) {
    const work = join(root, 'work');
    await mkdir(work);
    await symlink(work, join(root, 'alias'));
    return (
      (await overlap(work, join(root, 'alias/out'))) &&
      (await overlap(join(root, 'alias'), join(work, 'out'))) &&
      !(await overlap(work, join(root, 'output')))
    );
  },
};

// The folders that a case moved an old set to, which the test removes.
const kept = [];
/**
 * Nests the repository in another checkout, made by `makeCheckout`, with the
 * temporary folder inside the repository. The only places left for the old
 * set are then in a checkout, so the set must stay where it is.
 */
async function refusedInCheckout(root, makeCheckout) {
  const outer = join(root, 'outer');
  const repo = join(outer, 'inner');
  await mkdir(join(repo, '.git'), { recursive: true });
  await mkdir(join(repo, 'local-tmp'));
  await makeCheckout(outer);
  const output = join(repo, 'test/old-courses');
  const staging = join(repo, 'test/staging');
  await writeSet(output, 'Old.\n');
  await writeSet(staging, 'New.\n');
  const before = (await readdir(outer)).sort().join();
  const error = await withTemporary(join(repo, 'local-tmp'), () =>
    replaceFolder(staging, output, repo),
  ).then(
    () => undefined,
    (failure) => failure,
  );
  return (
    /TMPDIR/.test(error?.message ?? '') &&
    (await readdir(outer)).sort().join() === before &&
    (await readdir(join(repo, 'local-tmp'))).length === 0 &&
    (await readFile(join(output, 'README.md'), 'utf8')) === 'Old.\n' &&
    existsSync(join(staging, 'README.md'))
  );
}

/** Runs a step with the system temporary folder set to another folder. */
async function withTemporary(folder, step) {
  const saved = process.env.TMPDIR;
  process.env.TMPDIR = folder;
  try {
    return await step();
  } finally {
    if (saved === undefined) delete process.env.TMPDIR;
    else process.env.TMPDIR = saved;
  }
}

const failures = [];
for (const [name, run] of Object.entries(cases)) {
  const root = await mkdtemp(join(tmpdir(), 'install-test-'));
  try {
    if (!(await run(root))) failures.push(name);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  } finally {
    await rm(root, { recursive: true, force: true });
    for (const folder of kept.splice(0).filter(Boolean)) {
      await rm(folder, { recursive: true, force: true });
    }
  }
}
for (const failure of failures) console.error(`failed: ${failure}`);
console.log(
  `${Object.keys(cases).length - failures.length} of ${Object.keys(cases).length} cases passed`,
);
process.exitCode = failures.length ? 1 : 0;
