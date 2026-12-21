/**
 * Makes the set of old courses in test/old-courses with the old editors.
 * Usage: node scripts/old-courses/generate.mjs <work folder> <output folder>
 *   <host>=<app folder>...
 * The hosts are 0.28.0, 0.28.0-web, 0.16.0 and 0.11.0. The app folder is the
 * unpacked desktop release, or the built editor for the web host. With
 * --collect the last run in the work folder is used and nothing is started.
 * --compare <course> also checks that no text of that course is in the set.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cp,
  mkdir,
  readFile,
  readdir,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import JSZip from 'jszip';
import { writeBroken } from './broken.mjs';
import { coursesFor } from './courses.mjs';
import { missingBlocks } from './coverage.mjs';
import { formResults } from './forms.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    collect: { type: 'boolean', default: false },
    compare: { type: 'string' },
  },
});
const [workFolder, outputFolder] = positionals
  .slice(0, 2)
  .map((p) => resolve(p));
const hosts = positionals.slice(2).map((option) => option.split('='));

const maxFile = 500_000;
const maxTotal = 5_000_000;
const problems = [];

const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const byName = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

async function filesIn(folder) {
  const entries = await readdir(folder, {
    recursive: true,
    withFileTypes: true,
  });
  return entries
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name).slice(folder.length + 1))
    .map((path) => path.split(sep).join('/'))
    .sort(byName);
}

/** Stores what the release generated, and only the hashes of the rest. */
async function storePackage(zipPath, folder) {
  const zip = await JSZip.loadAsync(await readFile(zipPath));
  const hashes = {};
  for (const name of Object.keys(zip.files).sort(byName)) {
    if (zip.files[name].dir) continue;
    const data = await zip.files[name].async('nodebuffer');
    hashes[name] = sha256(data);
    if (/(^|\/)(cmi5\.xml|UCC_Schema\.json|config\.json)$/.test(name)) {
      await mkdir(dirname(join(folder, name)), { recursive: true });
      await writeFile(join(folder, name), data);
    }
  }
  await writeFile(
    join(folder, 'files.json'),
    `${JSON.stringify(hashes, null, 2)}\n`,
  );
}

async function collect(host, work) {
  const { projects, routes } = JSON.parse(
    await readFile(join(work, 'result.json'), 'utf8'),
  );
  const target = join(outputFolder, `v${host}`);
  const slides = [];
  for (const course of coursesFor(host)) {
    const from = join(
      projects.replace(/^\/work/, work),
      course.project,
      course.name,
    );
    const to = join(target, 'projects', course.project, course.name);
    await cp(from, to, { recursive: true });
    for (const path of await filesIn(to)) {
      if (path.endsWith('.md'))
        slides.push(await readFile(join(to, path), 'utf8'));
    }
    for (const { lesson, slide, form } of routes[course.name].filter(
      (r) => r.form,
    )) {
      const text = await readFile(
        join(to, lesson, `slide-${slide}.md`),
        'utf8',
      );
      for (const part of formResults[form].filter((p) => !text.includes(p))) {
        problems.push(`${host} ${course.name}: form ${form} lacks ${part}`);
      }
    }
    if (!course.neverSaved) {
      await storePackage(
        join(work, 'packages', `${course.name}.zip`),
        join(target, 'packages', course.name),
      );
    }
  }
  if (!host.endsWith('-web')) {
    for (const block of missingBlocks(host, slides)) {
      problems.push(`${host}: no slide for ${block}`);
    }
  }
  return routes;
}

async function writeManifest(allRoutes, broken) {
  const files = {};
  let total = 0;
  for (const path of await filesIn(outputFolder)) {
    if (path === 'README.md' || path === 'manifest.json') continue;
    const { size } = await stat(join(outputFolder, path));
    total += size;
    if (size > maxFile) problems.push(`${path} has ${size} bytes`);
    const [host, kind, , course, lesson, name] = path.split('/');
    const at = name?.match(/^slide-(\d+)\.md$/)?.[1];
    const route = allRoutes[host]?.[course]?.find(
      (entry) => entry.lesson === lesson && entry.slide === Number(at),
    )?.route;
    files[path] = {
      sha256: sha256(await readFile(join(outputFolder, path))),
      ...(kind === 'projects' && route && { route }),
    };
  }
  if (total > maxTotal) problems.push(`The set has ${total} bytes`);
  const sets = Object.fromEntries(
    hosts.map(([host]) => [
      `v${host}`,
      {
        tag: `v${host.replace('-web', '')}`,
        host: host.endsWith('-web')
          ? 'browser, folder in its private storage'
          : 'desktop, Linux',
        courses: Object.fromEntries(
          coursesFor(host).map(({ name, project, purpose }) => [
            name,
            { project, purpose },
          ]),
        ),
      },
    ]),
  );
  await writeFile(
    join(outputFolder, 'manifest.json'),
    `${JSON.stringify({ sets: { ...sets, broken }, files }, null, 2)}\n`,
  );
  console.log(`${Object.keys(files).length} files, ${total} bytes`);
}

const allRoutes = {};
for (const [host] of hosts) {
  await rm(join(outputFolder, `v${host}`), { recursive: true, force: true });
}
for (const [host, app] of hosts) {
  const work = join(workFolder, host);
  if (!values.collect) {
    await rm(work, { recursive: true, force: true });
    await mkdir(work, { recursive: true });
    const { status } = spawnSync(
      join(here, 'sandbox.sh'),
      [work, app, 'node', '/repo/scripts/old-courses/run.mjs', host],
      { stdio: 'inherit' },
    );
    if (status) problems.push(`${host}: the run ended with ${status}`);
  }
  allRoutes[`v${host}`] = await collect(host, work);
}
await writeManifest(allRoutes, await writeBroken(outputFolder));
const check = spawnSync(
  process.execPath,
  [
    join(here, 'check.mjs'),
    outputFolder,
    ...(values.compare ? ['--compare', values.compare] : []),
  ],
  { stdio: 'inherit' },
);
if (check.status) problems.push('The check for private content failed.');
for (const problem of problems) console.error(problem);
process.exitCode = problems.length ? 1 : 0;
