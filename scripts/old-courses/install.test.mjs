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
import { dirname, join } from 'node:path';
import {
  copyReadme,
  overlap,
  refusal,
  replaceFolder,
  snapshot,
} from './install.mjs';

const hosts = ['0.28.0', '0.28.0-web', '0.16.0', '0.11.0'];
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
  async 'a file added while the new set is made is kept'(root) {
    const output = join(root, 'output');
    const staging = join(root, 'staging');
    await writeSet(output);
    await writeSet(staging);
    const before = await snapshot(output);
    await writeFile(join(output, 'extra.txt'), 'Keep me.\n');
    const failed = await replaceFolder(staging, output, before).then(
      () => false,
      () => true,
    );
    return (
      failed &&
      (await readFile(join(output, 'extra.txt'), 'utf8')) === 'Keep me.\n' &&
      existsSync(join(staging, slide))
    );
  },
  async 'an unchanged set is replaced and no copy is left'(root) {
    const output = join(root, 'output');
    const staging = join(root, 'staging');
    await writeSet(output, 'Old.\n');
    await writeSet(staging, 'New.\n');
    await replaceFolder(staging, output, await snapshot(output));
    return (
      (await readFile(join(output, 'README.md'), 'utf8')) === 'New.\n' &&
      (await readdir(root)).join() === 'output'
    );
  },
  async 'the old set is put back when the new one cannot be put in place'(
    root,
  ) {
    const output = join(root, 'output');
    await writeSet(output, 'Old.\n');
    const before = await snapshot(output);
    const failed = await replaceFolder(join(root, 'gone'), output, before).then(
      () => false,
      () => true,
    );
    return (
      failed && (await readFile(join(output, 'README.md'), 'utf8')) === 'Old.\n'
    );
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

const failures = [];
for (const [name, run] of Object.entries(cases)) {
  const root = await mkdtemp(join(tmpdir(), 'install-test-'));
  try {
    if (!(await run(root))) failures.push(name);
  } catch (error) {
    failures.push(`${name}: ${error.message}`);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}
for (const failure of failures) console.error(`failed: ${failure}`);
console.log(
  `${Object.keys(cases).length - failures.length} of ${Object.keys(cases).length} cases passed`,
);
process.exitCode = failures.length ? 1 : 0;
