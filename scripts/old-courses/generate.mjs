/**
 * Makes the set of old courses in test/old-courses with the old editors.
 * Usage: node scripts/old-courses/generate.mjs <work folder> <output folder>
 *   <host>=<app folder>...
 * The hosts are 0.28.0 and 0.28.0-web. The app folder is the
 * unpacked desktop release, or the built editor for the web host. With
 * --collect the last run in the work folder is used and nothing is started.
 * --compare <course> also checks that no text of that course is in the set.
 *
 * Every input is checked before anything is written. Each run goes to a new
 * folder, and the set is written to a new folder too. Only when every run and
 * every check passed does the new set replace the old one. Nothing is ever
 * removed: an earlier run and the old set are moved aside, and their new
 * places are printed.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, statSync } from 'node:fs';
import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rename,
  stat,
  writeFile,
} from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import JSZip from 'jszip';
import { coursesFor, knownHosts, slideAt } from './courses.mjs';
import { missingBlocks } from './coverage.mjs';
import {
  copyReadme,
  overlap,
  physicalPath,
  refusal,
  replaceFolder,
} from './install.mjs';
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

// The README names Node 22. The generator and the reader run on this Node,
// and sandbox.sh runs each host on the node it finds on PATH, so both must
// have that major version.
const nodeMajor = 22;
const nodeOnPath = spawnSync('node', ['--version'], { encoding: 'utf8' });
for (const [which, version] of [
  ['the generator runs on', process.version],
  ['the node on PATH, which runs the hosts, is', nodeOnPath.stdout?.trim()],
]) {
  if (!version?.startsWith(`v${nodeMajor}.`)) {
    refuse(
      `These courses are made with Node ${nodeMajor}, but ${which} ${version || 'missing'}. Put Node ${nodeMajor} first on PATH and run again.`,
    );
  }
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
const physicalRepo = await physicalPath(repo);
for (const folder of [workFolder, outputFolder]) {
  const physical = await physicalPath(folder);
  if (
    physical === dirname(physical) ||
    physical === physicalRepo ||
    physicalRepo.startsWith(physical + sep)
  ) {
    refuse(`"${folder}" is not a folder that this script may replace.`);
  }
}
// Links are resolved, so that neither folder can reach into the other.
if (await overlap(workFolder, outputFolder)) {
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
const outputRefusal = await refusal(outputFolder, knownHosts);
if (outputRefusal) refuse(outputRefusal);
const oldSet = existsSync(oldManifest)
  ? JSON.parse(await readFile(oldManifest, 'utf8'))
  : undefined;

// A set is made as a whole. Leaving out a host that the set already has would
// drop it from the manifest, so that is refused.
if (oldSet) {
  const { sets } = oldSet;
  const named = new Set(hosts.map(([host]) => `v${host}`));
  const left = Object.keys(sets).filter((set) => !named.has(set));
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
  // Pairs keep every name, also one that an object would take for its
  // prototype.
  const pairs = [];
  for (const name of Object.keys(zip.files).sort(byName)) {
    if (zip.files[name].dir) continue;
    const data = await zip.files[name].async('nodebuffer');
    pairs.push([name, sha256(data)]);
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
    `${JSON.stringify(Object.fromEntries(pairs), null, 2)}\n`,
  );
  return pairs.map(([name]) => name);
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
  // An earlier run is moved aside, not removed.
  const work = join(workFolder, host);
  if (existsSync(work)) {
    const earlier = await mkdtemp(join(workFolder, `${host}.earlier-`));
    await rename(work, join(earlier, host));
    console.log(`The earlier run of ${host} is now in ${earlier}.`);
  }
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
    const packaged = await storePackage(
      join(work, 'packages', `${course.name}.zip`),
      join(target, 'packages', course.name),
    );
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

async function writeManifest(folder, runs) {
  const files = {};
  for (const path of await filesIn(folder)) {
    if (path === 'README.md' || path === 'manifest.json') continue;
    const [host, kind, , course, lesson, name] = path.split('/');
    const entry = routeOf(runs, host, course, lesson, name);
    const definition =
      kind === 'projects' &&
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
    sets,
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
await copyReadme(
  outputFolder,
  join(repo, 'test/old-courses/README.md'),
  staging,
);
await writeManifest(staging, runs);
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
  const old = await replaceFolder(staging, outputFolder, repo);
  if (old) {
    console.log(
      `The old set is now in ${old}. Nothing removes it, so remove it when you no longer need it.`,
    );
  }
}
