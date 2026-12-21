/**
 * Makes the set of old courses in test/old-courses with the old editors.
 * Usage: node scripts/old-courses/generate.mjs <work folder> <output folder>
 *   <host>=<app folder>...
 * The hosts are 0.28.0, 0.28.0-web, 0.16.0 and 0.11.0. The app folder is the
 * unpacked desktop release, or the built editor for the web host. With
 * --collect the last run in the work folder is used and nothing is started.
 * --compare <course> also checks that no text of that course is in the set.
 *
 * Nothing is removed before every input is checked. Each run goes to a new
 * folder, and the set is written to a new folder too. Only when every run and
 * every check passed does the new set replace the old one.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import {
  copyFile,
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import JSZip from 'jszip';
import { writeBroken } from './broken.mjs';
import { coursesFor, knownHosts, slideAt } from './courses.mjs';
import { missingBlocks } from './coverage.mjs';
import { failure } from './outcome.mjs';
import { formOptions, formResults } from './forms.mjs';
import { loadReader, missingAssets, readCourse } from './reader.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');

/** Stops before anything was changed. */
function refuse(message) {
  console.error(message);
  process.exit(2);
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    collect: { type: 'boolean', default: false },
    compare: { type: 'string' },
  },
});
if (positionals.length < 3) {
  refuse('Usage: generate.mjs <work folder> <output folder> <host>=<app>...');
}
const [workFolder, outputFolder] = positionals
  .slice(0, 2)
  .map((path) => resolve(path));
const hosts = positionals.slice(2).map((option) => {
  const at = option.indexOf('=');
  return at < 0 ? [option, ''] : [option.slice(0, at), option.slice(at + 1)];
});

// The checks below run before anything is removed or written.
for (const [host, app] of hosts) {
  if (!knownHosts.includes(host)) refuse(`Unknown host "${host}".`);
  if (
    !values.collect &&
    !(app && statSync(app, { throwIfNoEntry: false })?.isDirectory())
  ) {
    refuse(`The app folder of ${host} does not exist: "${app}".`);
  }
}
if (new Set(hosts.map(([host]) => host)).size !== hosts.length) {
  refuse('A host is named twice.');
}
for (const folder of [workFolder, outputFolder]) {
  if (
    folder === dirname(folder) ||
    folder === repo ||
    repo.startsWith(folder + sep)
  ) {
    refuse(`"${folder}" is not a folder that this script may replace.`);
  }
}
const inside = (folder, parent) =>
  folder === parent || folder.startsWith(parent + sep);
if (inside(outputFolder, workFolder) || inside(workFolder, outputFolder)) {
  refuse('The work folder and the output folder must not overlap.');
}
if (values.compare && !existsSync(values.compare)) {
  refuse(`The course to compare with does not exist: "${values.compare}".`);
}
if (values.collect) {
  for (const [host] of hosts) {
    if (!existsSync(join(workFolder, host, 'result.json'))) {
      refuse(`There is no finished run of ${host} in "${workFolder}".`);
    }
  }
}
// The output is replaced as a whole, so it must be missing, empty or a set
// that this script wrote, with nothing in it that its manifest does not list.
const oldManifest = join(outputFolder, 'manifest.json');
const oldSet = await ownedOutput();
async function ownedOutput() {
  const found = statSync(outputFolder, { throwIfNoEntry: false });
  if (!found) return undefined;
  if (!found.isDirectory()) refuse(`"${outputFolder}" is not a folder.`);
  const entries = await readdir(outputFolder, {
    recursive: true,
    withFileTypes: true,
  });
  if (!entries.length) return undefined;
  let manifest;
  try {
    manifest = JSON.parse(await readFile(oldManifest, 'utf8'));
  } catch {
    refuse(
      `"${outputFolder}" is not empty and has no readable manifest, so it is not a set that this script wrote.`,
    );
  }
  const listed = new Set([
    ...Object.keys(manifest.files ?? {}),
    'manifest.json',
    'README.md',
  ]);
  const folders = new Set(
    [...listed].flatMap((path) =>
      path
        .split('/')
        .slice(0, -1)
        .map((_, index, parts) => parts.slice(0, index + 1).join('/')),
    ),
  );
  for (const entry of entries) {
    const path = join(entry.parentPath, entry.name)
      .slice(outputFolder.length + 1)
      .split(sep)
      .join('/');
    const owned = entry.isFile()
      ? listed.has(path)
      : entry.isDirectory() && folders.has(path);
    if (!owned) {
      refuse(
        `"${outputFolder}" holds ${path}, which its manifest does not list. Move it away first.`,
      );
    }
  }
  return manifest;
}

// A set is made as a whole. Leaving out a host that the set already has would
// drop it from the manifest, so that is refused.
if (oldSet) {
  const { sets } = oldSet;
  const named = new Set(hosts.map(([host]) => `v${host}`));
  const left = Object.keys(sets).filter(
    (set) => set !== 'broken' && !named.has(set),
  );
  if (left.length) {
    refuse(
      `The set also has ${left.join(', ')}. Name every host to refresh it.`,
    );
  }
}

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

/**
 * Stores what the release generated for each lesson, and only the hashes of
 * the rest. The config files beside the player are samples of the player.
 */
async function storePackage(zipPath, folder) {
  const zip = await JSZip.loadAsync(await readFile(zipPath));
  const hashes = {};
  for (const name of Object.keys(zip.files).sort(byName)) {
    if (zip.files[name].dir) continue;
    const data = await zip.files[name].async('nodebuffer');
    hashes[name] = sha256(data);
    if (
      /^(cmi5\.xml|UCC_Schema\.json)$/.test(name) ||
      /^compiled_course\/.*\/config\.json$/.test(name)
    ) {
      await mkdir(dirname(join(folder, name)), { recursive: true });
      await writeFile(join(folder, name), data);
    }
  }
  await writeFile(
    join(folder, 'files.json'),
    `${JSON.stringify(hashes, null, 2)}\n`,
  );
  return Object.keys(hashes);
}

/** Notes a failed command and says whether the command ended well. */
function succeeded(name, result) {
  const reason = failure(result);
  if (reason) problems.push(`${name}: ${reason}`);
  return !reason;
}

/** Runs one host in a new folder and keeps it only when the run passed. */
async function runHost(host, app) {
  await mkdir(workFolder, { recursive: true });
  const fresh = await mkdtemp(join(workFolder, `${host}.run-`));
  const result = spawnSync(
    join(here, 'sandbox.sh'),
    [fresh, app, 'node', '/repo/scripts/old-courses/run.mjs', host],
    { stdio: 'inherit' },
  );
  if (!succeeded(`${host} run`, result)) {
    console.error(`The run of ${host} is kept for inspection in ${fresh}.`);
    return false;
  }
  const work = join(workFolder, host);
  await rm(work, { recursive: true, force: true });
  await rename(fresh, work);
  return true;
}

const reader = await loadReader();

async function collect(host, target) {
  const work = join(workFolder, host);
  const {
    projects,
    routes,
    packages = {},
  } = JSON.parse(await readFile(join(work, 'result.json'), 'utf8'));
  const slides = [];
  for (const course of coursesFor(host)) {
    const from = join(
      projects.replace(/^\/work/, work),
      course.project,
      course.name,
    );
    const to = join(target, 'projects', course.project, course.name);
    await cp(from, to, { recursive: true });
    const texts = new Map();
    for (const path of await filesIn(to)) {
      if (!path.endsWith('.md')) continue;
      const text = await readFile(join(to, path), 'utf8');
      texts.set(path, text);
      slides.push(text);
    }
    problems.push(
      ...readCourse(reader, course, texts).map((p) => `${host} ${p}`),
    );
    for (const { lesson, slide, form, route, text } of routes[course.name]) {
      const stored = texts.get(`${lesson}/slide-${slide}.md`);
      if (stored === undefined) {
        problems.push(
          `${host} ${course.name}: ${lesson} slide ${slide} is missing`,
        );
        continue;
      }
      for (const part of (formResults[form] ?? []).filter(
        (p) => !stored.includes(p),
      )) {
        problems.push(`${host} ${course.name}: form ${form} lacks ${part}`);
      }
      // A slide saved from the source view must hold exactly what was typed,
      // or the bytes that the slide says every release writes for it.
      const expected =
        course.lessons
          .flatMap((entry) => entry.slides)
          .find((entry) => entry.text === text)?.stored ?? text;
      if (route === 'source' && text !== undefined && !course.windowsLines) {
        if (stored !== expected) {
          problems.push(
            `${host} ${course.name}: source slide ${slide} changed`,
          );
        }
      }
    }
    let packaged;
    if (!course.neverSaved) {
      packaged = await storePackage(
        join(work, 'packages', `${course.name}.zip`),
        join(target, 'packages', course.name),
      );
    }
    problems.push(
      ...missingAssets(course.name, to, texts, packaged).map(
        (p) => `${host} ${p}`,
      ),
    );
  }
  if (!host.endsWith('-web')) {
    for (const block of missingBlocks(host, slides)) {
      problems.push(`${host}: no slide for ${block}`);
    }
  }
  return { routes, packages };
}

function routeOf(runs, host, course, lesson, name) {
  const at = Number(name?.match(/^slide-(\d+)\.md$/)?.[1]);
  return runs[host]?.routes[course]?.find(
    (entry) => entry.lesson === lesson && entry.slide === at,
  );
}

async function writeManifest(folder, runs, broken) {
  const files = {};
  for (const path of await filesIn(folder)) {
    if (path === 'README.md' || path === 'manifest.json') continue;
    const [host, kind, , course, lesson, name] = path.split('/');
    const entry = routeOf(runs, host, course, lesson, name);
    const definition =
      kind === 'projects' &&
      host !== 'broken' &&
      coursesFor(host.slice(1)).find((item) => item.name === course);
    const importFails =
      definition &&
      slideAt(definition, lesson, Number(name?.match(/^slide-(\d+)\.md$/)?.[1]))
        ?.importFails;
    files[path] = {
      sha256: sha256(await readFile(join(folder, path))),
      ...(kind === 'projects' && entry?.route && { route: entry.route }),
      ...(importFails && { expected: `import failure: ${importFails}` }),
      ...(kind === 'projects' &&
        entry?.lineEndings && {
          lineEndings: entry.lineEndings,
        }),
    };
  }
  const sets = Object.fromEntries(
    hosts.map(([host]) => [
      `v${host}`,
      {
        tag: `v${host.replace('-web', '')}`,
        host: host.endsWith('-web')
          ? 'browser, folder in its private storage'
          : 'desktop, Linux',
        courses: Object.fromEntries(
          coursesFor(host).map((course) => [
            course.name,
            {
              project: course.project,
              purpose: course.purpose,
              ...(course.notes?.[host] && { notes: course.notes[host] }),
              ...(course.neverSaved && { package: 'none, never exported' }),
              ...(runs[`v${host}`].packages[course.name] && {
                package: runs[`v${host}`].packages[course.name],
              }),
            },
          ]),
        ),
      },
    ]),
  );
  const manifest = {
    sets: { ...sets, broken },
    forms: formOptions,
    files,
  };
  await writeFile(
    join(folder, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
  );
}

/** The size guards count every file of the set, the manifest included. */
async function checkSizes(folder) {
  let total = 0;
  const paths = await filesIn(folder);
  for (const path of paths) {
    const { size } = await stat(join(folder, path));
    total += size;
    if (size > maxFile) problems.push(`${path} has ${size} bytes`);
  }
  if (total > maxTotal) problems.push(`The set has ${total} bytes`);
  console.log(`${paths.length} files, ${total} bytes`);
}

/** Puts the new set in place of the old one, keeping the old until then. */
async function replaceOutput(staging) {
  if (!existsSync(outputFolder)) {
    await mkdir(dirname(outputFolder), { recursive: true });
    await rename(staging, outputFolder);
    return;
  }
  const old = `${staging}.old`;
  await rename(outputFolder, old);
  try {
    await rename(staging, outputFolder);
  } catch (error) {
    // The old set goes back in place, and the new one stays in staging.
    await rename(old, outputFolder);
    throw error;
  }
  await rm(old, { recursive: true, force: true });
}

if (!values.collect) {
  for (const [host, app] of hosts) {
    if (!(await runHost(host, app))) {
      for (const problem of problems) console.error(problem);
      console.error('Nothing was collected, and the set was not changed.');
      process.exit(1);
    }
  }
}

await mkdir(dirname(outputFolder), { recursive: true });
const staging = await mkdtemp(
  join(dirname(outputFolder), `.${basename(outputFolder)}.new-`),
);
const runs = {};
for (const [host] of hosts) {
  runs[`v${host}`] = await collect(host, join(staging, `v${host}`));
}
const broken = await writeBroken(staging);
// The README of the set in the repository goes with every set.
await copyFile(
  join(repo, 'test/old-courses/README.md'),
  join(staging, 'README.md'),
);
await writeManifest(staging, runs, broken);
await checkSizes(staging);
const check = spawnSync(
  process.execPath,
  [
    join(here, 'check.mjs'),
    staging,
    ...(values.compare ? ['--compare', values.compare] : []),
  ],
  { stdio: 'inherit' },
);
succeeded('The check for private content', check);

if (problems.length) {
  for (const problem of problems) console.error(problem);
  console.error(`The set was not changed. The new one is in ${staging}.`);
  process.exitCode = 1;
} else {
  await replaceOutput(staging);
}
