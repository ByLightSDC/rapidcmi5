/**
 * Tests that the generator stops before it writes anything when the node on
 * PATH, which runs the hosts, is not Node 22. Run it with Node 22.
 * Usage: node scripts/old-courses/generate.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const generate = join(dirname(fileURLToPath(import.meta.url)), 'generate.mjs');

const scratch = await mkdtemp(join(tmpdir(), 'generate-node-'));
try {
  /** Runs the generator with a PATH that holds only a node of this version. */
  const runWith = async (version) => {
    const bin = join(scratch, `bin-${version ?? 'none'}`);
    await mkdir(bin);
    if (version) {
      const fake = join(bin, 'node');
      await writeFile(fake, `#!/bin/sh\necho ${version}\n`);
      await chmod(fake, 0o755);
    }
    const work = join(scratch, `work-${version ?? 'none'}`);
    const result = spawnSync(
      process.execPath,
      [generate, work, join(scratch, 'out'), 'unknown-host=app'],
      { encoding: 'utf8', env: { ...process.env, PATH: bin } },
    );
    return { ...result, wrote: existsSync(work) };
  };

  const cases = {
    'Node 24 on PATH is refused': [
      await runWith('v24.15.0'),
      'the node on PATH, which runs the hosts, is v24.15.0',
    ],
    'no node on PATH is refused': [
      await runWith(undefined),
      'the node on PATH, which runs the hosts, is missing',
    ],
    // With Node 22 the check passes, and the next check refuses the host.
    'Node 22 on PATH passes the check': [
      await runWith('v22.24.0'),
      'Unknown host "unknown-host".',
    ],
  };
  const failures = [];
  for (const [name, [result, expected]] of Object.entries(cases)) {
    if (result.status !== 2)
      failures.push(`${name}: ended with ${result.status}`);
    if (!result.stderr.includes(expected)) {
      failures.push(`${name}: no "${expected}" in ${result.stderr.trim()}`);
    }
    if (result.wrote) failures.push(`${name}: the work folder was made`);
  }
  for (const failure of failures) console.error(failure);
  console.log(
    failures.length
      ? `${failures.length} checks failed`
      : `${Object.keys(cases).length} of ${Object.keys(cases).length} cases passed`,
  );
  process.exitCode = failures.length ? 1 : 0;
} finally {
  await rm(scratch, { recursive: true, force: true });
}
