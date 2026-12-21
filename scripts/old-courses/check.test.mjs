/**
 * Tests the check with harmless canaries. Each file in `found` must give its
 * finding, and the files in `passed` must give none.
 * Usage: node scripts/old-courses/check.test.mjs
 */
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { nameFinder, personalLogin, privateNames } from './names.mjs';

const check = join(dirname(fileURLToPath(import.meta.url)), 'check.mjs');

const found = {
  'reserved-host.md': [
    'See https://wiki.canary.invalid/page.',
    'unknown host in a link',
  ],
  'mail.md': ['Write to someone@canary.invalid.', 'email address'],
  'login.md': [
    'Fetch ftp://files.canary.test/a.txt.',
    'unknown host in a link',
  ],
  'plain-host.md': [
    'The server build.canary.internal is down.',
    'unknown host',
  ],
  'address.md': ['Connect to 10.20.30.40 now.', 'IP address'],
  'cloud-host.md': ['Host ip-10-20-30-40 answered.', 'IP address'],
  'linux.md': ['/home/ubuntu/course', 'path of a home folder'],
  'mac.md': ['/Users/fixture/course', 'path of a home folder'],
  'windows.md': ['C:\\Users\\fixture\\course', 'path of a home folder'],
  'key.json': ['{ "password": "canary-value" }', 'password or key'],
};
const passed = {
  'example.md':
    'Write to author@example.com or open https://example.com/x and https://www.w3.org/1999/xhtml.',
  'local.md': 'Served from http://localhost:4300/ while it runs.',
  'numbers.md': 'Version 0.28.0 and a ratio of 3:4.',
  'platform.md': 'Ubuntu 22.04 and 24.04',
};

// The names are tested with fixed inputs, so that the result is the same on
// every computer, whatever its login and distribution.
const ubuntu = 'NAME="Ubuntu"\nID=ubuntu\nID_LIKE=debian\n';
const alma = 'ID="almalinux"\nID_LIKE="rhel centos fedora"\n';
const findName = nameFinder(['Bo', 'fixture-person']);
const names = (login) =>
  privateNames({
    people: ['Fixture Person'],
    host: 'canary-host',
    login,
    osRelease: ubuntu,
  });
const units = {
  'the login of this computer is looked for':
    names('canary').includes('canary'),
  'the login ubuntu on Ubuntu is not looked for':
    !names('ubuntu').includes('ubuntu'),
  'a personal login counts': personalLogin('canary', ubuntu) === 'canary',
  'the login ubuntu on Ubuntu does not count':
    personalLogin('ubuntu', ubuntu) === undefined,
  'a login named like a related distribution does not count':
    personalLogin('fedora', alma) === undefined,
  'a service account does not count':
    personalLogin('root', ubuntu) === undefined,
  'a short name is found as a word': findName('Written by bo.'),
  'a short name is not found inside a word': !findName('A bold border.'),
  'a long name is found inside other text': findName('x-fixture-person-y'),
};

const folder = await mkdtemp(join(tmpdir(), 'check-canaries-'));
try {
  for (const [name, [text]] of Object.entries(found)) {
    await writeFile(join(folder, name), `${text}\n`);
  }
  for (const [name, text] of Object.entries(passed)) {
    await writeFile(join(folder, name), `${text}\n`);
  }
  const result = spawnSync(process.execPath, [check, folder], {
    encoding: 'utf8',
  });
  const findings = result.stderr.split('\n').filter(Boolean);
  const failures = [];
  for (const [name, [, rule]] of Object.entries(found)) {
    if (!findings.includes(`${name}: ${rule}`)) {
      failures.push(`${name} gave no "${rule}"`);
    }
  }
  for (const name of Object.keys(passed)) {
    if (findings.some((line) => line.startsWith(`${name}:`))) {
      failures.push(`${name} gave a finding`);
    }
  }
  if (result.status !== 1)
    failures.push(`the check ended with ${result.status}`);
  for (const [name, passes] of Object.entries(units)) {
    if (!passes) failures.push(`${name}: no`);
  }
  for (const failure of failures) console.error(failure);
  console.log(
    failures.length
      ? `${failures.length} canaries failed`
      : `${Object.keys(found).length} found, ${Object.keys(passed).length} passed and ${Object.keys(units).length} name cases held as expected`,
  );
  process.exitCode = failures.length ? 1 : 0;
} finally {
  await rm(folder, { recursive: true, force: true });
}
