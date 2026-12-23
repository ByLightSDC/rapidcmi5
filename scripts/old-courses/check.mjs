/**
 * Fails when the set of old courses holds a real name, an address, a secret or
 * text from a course that must stay private.
 * Usage: node scripts/old-courses/check.mjs <folder> [--compare <course>]
 * A finding names the file in the set and the rule. It never prints the text,
 * so that the output of a failed check is safe to share. Text from a private
 * course is only looked for when that course is given with --compare.
 * Its test sets OLD_COURSES_LOGIN and OLD_COURSES_OS_RELEASE in place of the
 * login of this computer and /etc/os-release.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { hostname, userInfo } from 'node:os';
import { basename, extname, join, relative } from 'node:path';
import { parseArgs } from 'node:util';
import { nameFinder, privateNames } from './names.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { compare: { type: 'string', multiple: true, default: [] } },
});
const [folder] = positionals;
if (!folder) throw new Error('Name the folder with the set.');

const textFiles = new Set([
  '.md',
  '.yaml',
  '.yml',
  '.json',
  '.xml',
  '.svg',
  '.vtt',
  '.txt',
]);

/** Hosts that the old releases or these invented courses may name. */
const allowedHosts = [
  /(^|\.)example\.com$/,
  /^www\.youtube\.com$/,
  /^creativecommons\.org$/,
  /^www\.w3\.org$/,
  /^w3id\.org$/,
  /^purl\.org$/,
  /^adlnet\.gov$/,
  /^rapidcmi5\.com$/,
];

const secrets = {
  'private key': /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  'cloud key': /\b(AKIA|ASIA)[A-Z0-9]{16}\b/,
  'access token': /\b(gh[opusr]_|github_pat_|glpat-|xox[abprs]-|sk-)[\w-]{10,}/,
  'signed token': /\beyJ[\w-]{10,}\.[\w-]{10,}\./,
  'login in an address': /\/\/[^/\s:@"']+:[^/\s@"']+@/,
  'password or key':
    /(password|passwd|secret|api[_-]?key|token)["']?\s*[:=]\s*["']?[^\s"',}]{4,}/i,
};

const isAllowed = (host) =>
  host === 'localhost' || allowedHosts.some((allowed) => allowed.test(host));

/** The host of every address with a scheme, without a login or a port. */
const urlHost = /\b[a-z][a-z0-9+.-]*:\/\/(?:[^/\s@"'<>]*@)?([a-z0-9.-]+)/gi;
const emailDomain = /\b[\w.+-]+@((?:[a-z0-9-]+\.)+[a-z0-9-]+)\b/gi;

const endings =
  'com|net|org|io|dev|gov|mil|edu|local|internal|lan|corp|cloud|app|ai|co|us|uk|de';
const hostPattern = new RegExp(
  `\\b(?:[a-z0-9-]+\\.)+(?:${endings})\\b(?![\\w-]|\\.\\w)`,
  'gi',
);

async function filesIn(root) {
  const entries = await readdir(root, { recursive: true, withFileTypes: true });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .filter((path) => !/[\\/]\.(git|rapid-git)[\\/]/.test(path));
}

/** Names of the people who work on this repository and of this computer. */
async function namesHere() {
  const log = execFileSync(
    'git',
    ['log', '--all', '--format=%an%n%ae%n%cn%n%ce'],
    {
      encoding: 'utf8',
      maxBuffer: 100_000_000,
    },
  );
  return privateNames({
    people: new Set(log.split('\n')),
    host: hostname(),
    login: process.env.OLD_COURSES_LOGIN ?? userInfo().username,
    osRelease: await readFile(
      process.env.OLD_COURSES_OS_RELEASE ?? '/etc/os-release',
      'utf8',
    ).catch(() => ''),
  });
}

/**
 * The words of the text. The syntax of the blocks is left out, because every
 * course that has a quiz or a tab has it in common.
 */
const words = (text) =>
  text
    .replace(/^ *:+\w+|style="[^"]*"|\b\w+=(?=")|"\w+"(?=\s*:)/gm, ' ')
    .replace(/<[^>]*>|&\w+;/g, ' ')
    .match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? [];

/** Every run of five words, as one string each. */
function runs(text, length = 5) {
  const list = words(text.toLowerCase());
  return new Set(
    list
      .slice(length - 1)
      .map((_, at) => list.slice(at, at + length).join(' ')),
  );
}

const ids = (text) =>
  new Set(
    text
      .toLowerCase()
      .match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g),
  );

const sha256 = (data) => createHash('sha256').update(data).digest('hex');

const findings = [];
const report = (path, rule) =>
  findings.push(`${relative(folder, path)}: ${rule}`);

const set = await Promise.all(
  (await filesIn(folder)).map(async (path) => {
    const data = await readFile(path);
    const isText = textFiles.has(extname(path));
    // The text inside a media file is still read for names and secrets.
    return {
      path,
      data,
      isText,
      text: data.toString(isText ? 'utf8' : 'latin1'),
    };
  }),
);

const hasName = nameFinder(await namesHere());
for (const { path, text, isText } of set) {
  const content = `${relative(folder, path)}\n${text}`;
  if (hasName(content)) report(path, 'real name');
  if (/(\/home\/|\/Users\/|[A-Z]:\\Users\\)/.test(content)) {
    report(path, 'path of a home folder');
  }
  for (const [rule, pattern] of Object.entries(secrets)) {
    if (pattern.test(content)) report(path, rule);
  }
  if (!isText) continue;
  for (const host of content.match(hostPattern) ?? []) {
    if (!isAllowed(host.toLowerCase())) {
      report(path, 'unknown host');
    }
  }
  // An address in a link or an email is checked whatever its ending.
  for (const [, host] of content.matchAll(urlHost)) {
    if (!isAllowed(host.toLowerCase())) report(path, 'unknown host in a link');
  }
  for (const [, domain] of content.matchAll(emailDomain)) {
    if (!isAllowed(domain.toLowerCase())) report(path, 'email address');
  }
  // Cloud hosts often carry their address in the name, as in ip-10-0-0-1.
  if (
    /\b(?!0\.|127\.)(?:\d{1,3}\.){3}\d{1,3}\b/.test(content) ||
    /\bip-(?:\d{1,3}-){3}\d{1,3}\b/i.test(content)
  ) {
    report(path, 'IP address');
  }
}

for (const course of values.compare) {
  const real = await Promise.all(
    (await filesIn(course)).map(async (path) => {
      const data = await readFile(path);
      return {
        path,
        data,
        text: textFiles.has(extname(path)) ? data.toString() : '',
      };
    }),
  );
  if (!real.some(({ text }) => text)) {
    throw new Error('The course to compare with has no text to read.');
  }
  const hashes = new Set(real.map(({ data }) => sha256(data)));
  const allText = real.map(({ text }) => text).join('\n');
  const realIds = ids(allText);
  const realRuns = new Set();
  for (const { text } of real) for (const run of runs(text)) realRuns.add(run);
  const realNames = new Set(
    real.map(({ path }) => basename(path).toLowerCase()),
  );
  for (const { path, data, text, isText } of set) {
    if (data.length && hashes.has(sha256(data)))
      report(path, 'same file as the private course');
    if (!isText) continue;
    if ([...ids(text)].some((id) => realIds.has(id))) {
      report(path, 'id from the private course');
    }
    const shared = [...runs(text)].filter((run) => realRuns.has(run));
    if (shared.length) report(path, 'text from the private course');
    // Names that every course or repository has prove nothing.
    if (
      realNames.has(basename(path).toLowerCase()) &&
      !/^(slide-\d+\.md|rc5\.yaml|cmi5\.xml|config\.json|readme\.md)$/i.test(
        basename(path),
      )
    ) {
      report(path, 'file name from the private course');
    }
  }
}

for (const finding of findings) console.error(finding);
console.log(
  `${set.length} files checked${values.compare.length ? ' and compared' : ', not compared with a private course'}, ${findings.length} findings`,
);
process.exitCode = findings.length ? 1 : 0;
