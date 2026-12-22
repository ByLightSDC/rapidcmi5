import {
  completedSaveProblems,
  ContractRun,
  describeInjection,
  fixtureAuthor,
  fixtureBranch,
  fixtureFiles,
  fixturePaths,
  Injection,
  MatrixPoint,
  Outcome,
  outcomes,
  pointName,
  ProjectFiles,
  receiptProblems,
  requiredInjections,
  Revisions,
  saveTime,
  SaveReceipt,
  Scenario,
  ScenarioId,
  scenarios,
  snapshotProject,
  stableReopenProblems,
  StorageStep,
} from '@rapid-cmi5/storage-contract';
import { ChildProcess, fork } from 'child_process';
import { build } from 'esbuild';
import fs from 'fs';
import git from 'isomorphic-git';
import os from 'os';
import path from 'path';

// The desktop editor saves through the main process: the window asks
// ElectronFsHandler to write, remove and stage each file, and the handler
// works on the disk with Node's file system and isomorphic-git. This spec
// runs the handler from this folder in a process of its own on a real
// temporary folder, makes the calls the window makes for each scenario of
// the shared contract, and refuses one Node file call or kills the process
// with SIGKILL right after one. A fresh process then reopens the project
// twice, and the folder is read cold after each reopen. The window itself is
// not run here, so the calls follow the window's order as the browser
// storage run of the same contract records it.

const gitDirectory = '.git';
const repository = '/localFileSystem/contract-project';

/** A call the window makes to the handler, by method name and arguments. */
interface HandlerCall {
  method: 'writeFile' | 'rm' | 'gitAdd' | 'gitRemove' | 'gitCommit';
  args: (string | Uint8Array)[];
}

/** What the parent asks of one handler process. */
interface Request {
  root: string;
  calls: HandlerCall[];
  injection: Injection | null;
  /** Open the project instead of saving: read the manifest and the Git status. */
  open: boolean;
}

/** What a handler process reports before it exits or is killed. */
interface Report {
  steps: StorageStep[];
  refused: number | null;
  /** The first call that failed, as the window would show it, or null. */
  failure: string | null;
}

/**
 * The body of a handler process, sent to it as source. It takes everything
 * it uses as arguments, because it runs apart from this module.
 */
function handlerProcess({
  ElectronFsHandler,
  fs,
  path,
  saveTime,
  repository,
}: {
  ElectronFsHandler: new (
    isTestMode: boolean,
  ) => Record<string, (...args: unknown[]) => Promise<unknown>>;
  fs: typeof import('fs');
  path: typeof import('path');
  saveTime: string;
  repository: string;
}) {
  const send = (report: Report) =>
    new Promise<void>((resolve) => process.send?.(report, () => resolve()));
  process.once('message', async ({ root, calls, injection, open }: Request) => {
    // Commits record the time, and the contract compares them across runs.
    Date.now = () => Date.parse(saveTime);
    const report: Report = { steps: [], refused: null, failure: null };
    const inside = (target: unknown) =>
      typeof target === 'string' &&
      !path.relative(root, path.resolve(target)).startsWith('..');
    const relative = (target: string) =>
      path.relative(root, path.resolve(target)).split(path.sep).join('/');
    // Each Node call that changes the project is one storage step.
    const step = async <T>(
      action: StorageStep['action'],
      target: string,
      run: () => Promise<T>,
    ) => {
      report.steps.push({ action, path: relative(target) });
      const number = report.steps.length;
      if (injection?.how === 'refuse' && injection.step === number) {
        report.refused = number;
        throw Object.assign(
          new Error(`EIO: i/o error, ${action} '${target}'`),
          { code: 'EIO' },
        );
      }
      const result = await run();
      if (injection?.how === 'kill' && injection.step === number) {
        await send(report);
        process.kill(process.pid, 'SIGKILL');
      }
      return result;
    };
    const promises = fs.promises;
    const original = { ...promises };
    // A write is two steps, so that a refusal can fall between cutting the
    // file short and writing its bytes, as a full disk does.
    promises.writeFile = (async (file, data, options) => {
      if (!inside(file)) return original.writeFile(file, data, options);
      await step('truncate', file as string, async () =>
        (await original.open(file as string, 'w')).close(),
      );
      return step('write', file as string, () =>
        original.writeFile(file, data, options),
      );
    }) as typeof promises.writeFile;
    promises.mkdir = (async (folder, options) => {
      let missing = String(folder);
      while (!fs.existsSync(path.dirname(missing)))
        missing = path.dirname(missing);
      if (!inside(folder) || fs.existsSync(missing))
        return original.mkdir(folder, options);
      return step('listing', missing, () => original.mkdir(folder, options));
    }) as typeof promises.mkdir;
    for (const name of ['rm', 'unlink', 'rmdir'] as const) {
      const remove = original[name] as (...args: unknown[]) => Promise<void>;
      promises[name] = (async (target: string, ...rest: unknown[]) =>
        inside(target) && fs.existsSync(target)
          ? step('delete', target, () => remove(target, ...rest))
          : remove(target, ...rest)) as never;
    }
    const handler = new ElectronFsHandler(false);
    try {
      if (open) {
        await handler.readFile(`${repository}/contract/RC5.yaml`);
        await handler.getStatus(repository);
      } else {
        for (const { method, args } of calls) await handler[method](...args);
      }
    } catch (error) {
      report.failure = error instanceof Error ? error.message : String(error);
    }
    await send(report);
    process.exit(0);
  });
}

let handlerScript: Promise<string> | undefined;

/**
 * Builds the handler process from this folder's fileSystem.ts. The Electron
 * app and the modules the save does not use are replaced as in the unit
 * tests beside it, and isomorphic-git and Node's file system are real.
 */
function buildHandlerProcess() {
  handlerScript ??= build({
    stdin: {
      contents: `
        import fs from 'fs';
        import path from 'path';
        import { ElectronFsHandler } from './fileSystem';
        (${handlerProcess.toString()})({
          ElectronFsHandler,
          fs,
          path,
          saveTime: ${JSON.stringify(saveTime)},
          repository: ${JSON.stringify(repository)},
        });
      `,
      resolveDir: __dirname,
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    write: false,
    plugins: [
      {
        name: 'replace-electron',
        setup(builder) {
          const replaced: Record<string, string> = {
            electron: `export const app = { getPath: () => process.env.RC5_USER_DATA };
              export const dialog = {};`,
            '@rapid-cmi5/cmi5-build-common':
              'export const sortProjectMetas = (metas) => metas;',
            '../cmi5Builder/build': 'export const getAssetPath = () => "";',
            '../userSettings/recentProjects': `export const recentProjectsStore = { get: () => [] };
              export const addRecentProject = () => undefined;
              export const removeRecentProject = () => undefined;`,
          };
          builder.onResolve(
            {
              filter:
                /^(electron|@rapid-cmi5\/cmi5-build-common|\.\.\/cmi5Builder\/build|\.\.\/userSettings\/recentProjects)$/,
            },
            (args) => ({ path: args.path, namespace: 'replaced' }),
          );
          builder.onLoad({ filter: /.*/, namespace: 'replaced' }, (args) => ({
            contents: replaced[args.path],
            loader: 'js',
          }));
        },
      },
    ],
  }).then(({ outputFiles }) => {
    const file = path.join(
      fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-contract-handler-')),
      'handler.js',
    );
    fs.writeFileSync(file, outputFiles[0].text);
    return file;
  });
  return handlerScript;
}

/** Runs one handler process and returns its report and how it ended. */
async function runHandler(userData: string, request: Request) {
  const child: ChildProcess = fork(await buildHandlerProcess(), [], {
    env: { ...process.env, RC5_USER_DATA: userData },
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  const received: { report?: Report } = {};
  child.on('message', (message: Report) => {
    received.report = message;
  });
  const signal = await new Promise<NodeJS.Signals | null>((resolve, reject) => {
    child.once('error', reject);
    // The process has closed its channel by then, so its report has arrived.
    child.once('close', (_code, signal) => resolve(signal));
    child.send(request);
  });
  if (!received.report) throw new Error('The handler process sent no report.');
  return { report: received.report, signal };
}

/** The fixture course committed once by Git in the project folder. */
async function seedFixture(root: string) {
  const repo = { fs, dir: root };
  await git.init({ ...repo, defaultBranch: fixtureBranch });
  for (const [file, bytes] of Object.entries(fixtureFiles)) {
    fs.mkdirSync(path.join(root, file, '..'), { recursive: true });
    fs.writeFileSync(path.join(root, file), bytes);
    await git.add({ ...repo, filepath: file });
  }
  await git.setConfig({
    ...repo,
    path: 'user.name',
    value: fixtureAuthor.name,
  });
  await git.setConfig({
    ...repo,
    path: 'user.email',
    value: fixtureAuthor.email,
  });
  await git.commit({
    ...repo,
    message: 'Fixture course',
    author: fixtureAuthor,
  });
}

/** Reads every folder and file under the project root. */
function readProject(root: string) {
  const files: ProjectFiles = {};
  for (const entry of fs.readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    const full = path.join(entry.parentPath, entry.name);
    const relative = path.relative(root, full).split(path.sep).join('/');
    files[relative] = entry.isDirectory()
      ? null
      : new Uint8Array(fs.readFileSync(full));
  }
  return snapshotProject(files, gitDirectory);
}

const at = (file: string) => `${repository}/${file}`;
const changed = (file: string, bytes: Uint8Array) =>
  Buffer.compare(Buffer.from(bytes), Buffer.from(fixtureFiles[file] ?? [])) !==
  0;

/**
 * The calls the window makes for a scenario: it writes the slides and other
 * files, removes the deleted ones and writes the manifest last, then stages
 * each file whose bytes changed and commits when the author asked to.
 */
function windowCalls(scenario: Scenario): HandlerCall[] {
  if (scenario.id === 'case-rename') {
    // A rename by case only moves the file through a temporary name, by
    // copying it, so that it works on disks that ignore case.
    const folder = path.posix.dirname(fixturePaths.image);
    const temporary = `${folder}/.${path.posix.basename(fixturePaths.image)}.renaming`;
    const bytes = fixtureFiles[fixturePaths.image];
    return [
      { method: 'writeFile', args: [at(temporary), bytes] },
      { method: 'rm', args: [at(fixturePaths.image)] },
      { method: 'writeFile', args: [at(fixturePaths.imageRenamed), bytes] },
      { method: 'rm', args: [at(temporary)] },
    ];
  }
  const written = Object.entries(scenario.written);
  const isManifest = ([file]: [string, Uint8Array]) =>
    file === fixturePaths.manifest;
  const write = ([file, bytes]: [string, Uint8Array]): HandlerCall => ({
    method: 'writeFile',
    args: [at(file), bytes],
  });
  const calls: HandlerCall[] = [
    ...written.filter((entry) => !isManifest(entry)).map(write),
    ...scenario.removed.map(
      (file): HandlerCall => ({
        method: 'rm',
        args: [at(file)],
      }),
    ),
    ...written.filter(isManifest).map(write),
  ];
  if (scenario.stages) {
    for (const [file, bytes] of written) {
      if (changed(file, bytes))
        calls.push({ method: 'gitAdd', args: [repository, file] });
    }
    for (const file of scenario.removed)
      calls.push({ method: 'gitRemove', args: [repository, file] });
  }
  if (scenario.commits) {
    calls.push({
      method: 'gitCommit',
      args: [
        repository,
        `File: ${fixturePaths.firstSlide}, Operation: Edit`,
        fixtureAuthor.name,
        fixtureAuthor.email,
      ],
    });
  }
  return calls;
}

interface DesktopRun extends ContractRun {
  report: Report;
  signal: NodeJS.Signals | null;
}

async function runScenario(
  scenario: Scenario,
  injection: Injection | null,
): Promise<DesktopRun> {
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-contract-'));
  const root = path.join(userData, 'RapidCMI5', repository);
  try {
    fs.mkdirSync(root, { recursive: true });
    await seedFixture(root);
    const before = readProject(root);
    const { report, signal } = await runHandler(userData, {
      root,
      calls: windowCalls(scenario),
      injection,
      open: false,
    });
    const receipt: SaveReceipt | null =
      signal === 'SIGKILL'
        ? null
        : report.failure
          ? { state: 'failed', message: report.failure }
          : { state: 'saved', message: 'every handler call resolved' };
    const openings: (string | null)[] = [];
    const reopened = [];
    for (let i = 0; i < 2; i++) {
      const opened = await runHandler(userData, {
        root,
        calls: [],
        injection: null,
        open: true,
      });
      openings.push(opened.report.failure);
      reopened.push(readProject(root));
    }
    return {
      before,
      receipt,
      openings,
      reopened,
      steps: report.steps,
      report,
      signal,
    };
  } finally {
    fs.rmSync(userData, { recursive: true, force: true });
  }
}

/**
 * Checks, outside any mark, that an injection hit the step of the control
 * run it names: the same steps came first, a refusal refused that step, and
 * a kill ended the process with SIGKILL right after it.
 */
function expectInjectionReached(
  control: DesktopRun,
  run: DesktopRun,
  injection: Injection,
) {
  expect(run.steps.slice(0, injection.step)).toEqual(
    control.steps.slice(0, injection.step),
  );
  if (injection.how === 'refuse') {
    expect(run.report.refused).toBe(injection.step);
    expect(run.signal).toBeNull();
  } else {
    expect(run.report.refused).toBeNull();
    expect(run.signal).toBe('SIGKILL');
    expect(run.steps).toHaveLength(injection.step);
  }
}

function describeMatrix(scenario: Scenario, points: MatrixPoint[]) {
  describe(`desktop, ${scenario.title}`, () => {
    let control: DesktopRun;
    let revisions: Revisions;
    const runs = new Map<MatrixPoint, DesktopRun>();

    beforeAll(async () => {
      control = await runScenario(scenario, null);
      revisions = { before: control.before, after: control.reopened[0] };
      const done = await Promise.all(
        points.map((point) => runScenario(scenario, point)),
      );
      points.forEach((point, i) => runs.set(point, done[i]));
      // A marked case only finds its run here, so a missing run fails the setup.
      expect(runs.size).toBe(points.length);
    }, 120_000);

    it('a completed save reopens the saved revision twice and says saved', () => {
      expect(control.receipt?.state).toBe('saved');
      expect(control.openings).toEqual([null, null]);
      expect(completedSaveProblems(scenario, revisions, gitDirectory)).toEqual(
        [],
      );
      expect(stableReopenProblems(control.reopened)).toEqual([]);
      expect(
        control.receipt &&
          receiptProblems(control.receipt, control.reopened, revisions),
      ).toEqual([]);
    });

    it('the matrix interrupts the save at every point the contract requires', () => {
      const named = (injections: Injection[]) =>
        injections.map((injection) =>
          describeInjection(injection, control.steps),
        );
      expect(named(points)).toEqual(
        named(requiredInjections(control.steps, gitDirectory)),
      );
    });

    const shared = () => ({ control, runs, revisions });
    for (const point of points) {
      const name = pointName(point);
      it(`${name}: the injection hits that step`, () => {
        const { control, runs } = shared();
        const run = runs.get(point);
        if (!run) throw new Error('The run of this injection is missing.');
        expect(describeInjection(point, control.steps)).toBe(name);
        expectInjectionReached(control, run, point);
      });
      for (const [outcome, { title, problems }] of Object.entries(outcomes)) {
        if (outcome === 'receipt' && point.how === 'kill') continue;
        const mark = point.marks?.[outcome as Outcome];
        const check = () => {
          const { runs, revisions } = shared();
          const run = runs.get(point);
          if (!run) throw new Error('The run of this injection is missing.');
          expect(problems(scenario, run, revisions, gitDirectory)).toEqual([]);
        };
        // Jest's failing test is the expected failure: it fails the run when
        // the loss it names is no longer there.
        if (mark) it.failing(`${name}: ${title} (${mark})`, check);
        else it(`${name}: ${title}`, check);
      }
    }
  });
}

// The losses today's handler shows, each named once and used by every point
// that shows it.
const emptied = (what: string) =>
  `A refused write leaves ${what} empty after reopening, because the handler writes over the file in place.`;
const emptySlide = emptied('the slide');
const emptyManifest = emptied('the course manifest');
const emptyRenamedSlide = emptied('the renamed slide');
const emptyNewSlide = emptied('the new slide');
const emptyPhoto = emptied('the pasted image');
const emptyRenamedImage = emptied('the renamed image');
const unstaged =
  'The saved files reopen with the Git index from before the save, because the save stopped before staging them.';
const renamedBesideOld =
  'The renamed slide reopens beside its old file and a manifest that does not list it.';
const renamedUnlisted =
  'The renamed slide reopens while the manifest still lists the old file, which is gone.';
const lessonUnlisted =
  "The new lesson's slide reopens while the manifest does not list the lesson.";
const deletedStillListed =
  'The deleted slide is gone while the manifest still lists it.';
const temporaryOnly =
  'The image reopens only under its temporary name, because the rename stopped after removing the old name.';

const desktopMatrix: Record<ScenarioId, MatrixPoint[]> = {
  'slide-edit': [
    { how: 'refuse', step: 1, hits: 'truncate contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    {
      how: 'refuse',
      step: 3,
      hits: 'truncate contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 4,
      hits: 'write contract/RC5.yaml',
      marks: { 'touched files': emptyManifest, 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 5,
      hits: 'truncate .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
    },
    {
      how: 'refuse',
      step: 8,
      hits: 'write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 9, hits: 'truncate .git/index' },
    { how: 'refuse', step: 10, hits: 'write .git/index' },
    {
      how: 'kill',
      step: 2,
      hits: 'write contract/intro/opening.md',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 4,
      hits: 'write contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 8,
      hits: 'write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 10, hits: 'write .git/index' },
  ],
  'slide-rename': [
    { how: 'refuse', step: 1, hits: 'truncate contract/intro/revised.md' },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/revised.md',
      marks: { 'touched files': emptyRenamedSlide },
    },
    {
      how: 'refuse',
      step: 3,
      hits: 'delete contract/intro/opening.md',
      marks: { 'one revision': renamedBesideOld },
    },
    {
      how: 'refuse',
      step: 4,
      hits: 'truncate contract/RC5.yaml',
      marks: { 'one revision': renamedUnlisted },
    },
    {
      how: 'refuse',
      step: 5,
      hits: 'write contract/RC5.yaml',
      marks: { 'touched files': emptyManifest, 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 6,
      hits: 'truncate .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
    },
    {
      how: 'refuse',
      step: 9,
      hits: 'write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 10, hits: 'truncate .git/index' },
    { how: 'refuse', step: 11, hits: 'write .git/index' },
    {
      how: 'refuse',
      step: 12,
      hits: 'truncate .git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca',
    },
    { how: 'refuse', step: 16, hits: 'truncate .git/index' },
    {
      how: 'kill',
      step: 2,
      hits: 'write contract/intro/revised.md',
      marks: { 'one revision': renamedBesideOld },
    },
    {
      how: 'kill',
      step: 3,
      hits: 'delete contract/intro/opening.md',
      marks: { 'one revision': renamedUnlisted },
    },
    {
      how: 'kill',
      step: 5,
      hits: 'write contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 9,
      hits: 'write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 11, hits: 'write .git/index' },
    {
      how: 'kill',
      step: 15,
      hits: 'write .git/objects/37/4fe9c53f880c75b7ca03cec3c4727ee9c6efca',
    },
    { how: 'kill', step: 19, hits: 'write .git/index' },
  ],
  'new-lesson': [
    { how: 'refuse', step: 1, hits: 'truncate contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    { how: 'refuse', step: 3, hits: 'listing contract/second' },
    { how: 'refuse', step: 4, hits: 'truncate contract/second/slide-1.md' },
    {
      how: 'refuse',
      step: 5,
      hits: 'write contract/second/slide-1.md',
      marks: { 'touched files': emptyNewSlide },
    },
    {
      how: 'refuse',
      step: 6,
      hits: 'truncate contract/RC5.yaml',
      marks: { 'one revision': lessonUnlisted },
    },
    {
      how: 'refuse',
      step: 7,
      hits: 'write contract/RC5.yaml',
      marks: { 'touched files': emptyManifest, 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 8,
      hits: 'truncate .git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8',
    },
    {
      how: 'refuse',
      step: 11,
      hits: 'write .git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 12, hits: 'truncate .git/index' },
    { how: 'refuse', step: 13, hits: 'write .git/index' },
    {
      how: 'refuse',
      step: 14,
      hits: 'truncate .git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533',
    },
    { how: 'refuse', step: 18, hits: 'truncate .git/index' },
    { how: 'kill', step: 2, hits: 'write contract/intro/opening.md' },
    { how: 'kill', step: 3, hits: 'listing contract/second' },
    {
      how: 'kill',
      step: 5,
      hits: 'write contract/second/slide-1.md',
      marks: { 'one revision': lessonUnlisted },
    },
    {
      how: 'kill',
      step: 7,
      hits: 'write contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 11,
      hits: 'write .git/objects/c1/2071833910e3c7535ad380e5e7141d7f4aeef8',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 13, hits: 'write .git/index' },
    {
      how: 'kill',
      step: 17,
      hits: 'write .git/objects/bd/838ad4cac23a1232ff9f75b3f161ea3c40e533',
    },
    { how: 'kill', step: 19, hits: 'write .git/index' },
  ],
  'image-paste': [
    {
      how: 'refuse',
      step: 1,
      hits: 'truncate contract/intro/Assets/Images/photo.png',
    },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/Assets/Images/photo.png',
      marks: { 'touched files': emptyPhoto },
    },
    {
      how: 'refuse',
      step: 3,
      hits: 'truncate .git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9',
    },
    {
      how: 'refuse',
      step: 6,
      hits: 'write .git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 7, hits: 'truncate .git/index' },
    { how: 'refuse', step: 8, hits: 'write .git/index' },
    {
      how: 'kill',
      step: 2,
      hits: 'write contract/intro/Assets/Images/photo.png',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 6,
      hits: 'write .git/objects/56/83d6e129f74d8317f2bee302bbdb9ee69940f9',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 8, hits: 'write .git/index' },
  ],
  'case-rename': [
    {
      how: 'refuse',
      step: 1,
      hits: 'truncate contract/intro/Assets/Images/.diagram.png.renaming',
    },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/Assets/Images/.diagram.png.renaming',
    },
    {
      how: 'refuse',
      step: 3,
      hits: 'delete contract/intro/Assets/Images/diagram.png',
    },
    {
      how: 'refuse',
      step: 4,
      hits: 'truncate contract/intro/Assets/Images/Diagram.png',
      marks: { 'one revision': temporaryOnly },
    },
    {
      how: 'refuse',
      step: 5,
      hits: 'write contract/intro/Assets/Images/Diagram.png',
      marks: { 'touched files': emptyRenamedImage },
    },
    {
      how: 'refuse',
      step: 6,
      hits: 'delete contract/intro/Assets/Images/.diagram.png.renaming',
    },
    {
      how: 'kill',
      step: 2,
      hits: 'write contract/intro/Assets/Images/.diagram.png.renaming',
    },
    {
      how: 'kill',
      step: 3,
      hits: 'delete contract/intro/Assets/Images/diagram.png',
      marks: { 'one revision': temporaryOnly },
    },
    {
      how: 'kill',
      step: 5,
      hits: 'write contract/intro/Assets/Images/Diagram.png',
    },
    {
      how: 'kill',
      step: 6,
      hits: 'delete contract/intro/Assets/Images/.diagram.png.renaming',
    },
  ],
  'slide-delete': [
    { how: 'refuse', step: 1, hits: 'truncate contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    { how: 'refuse', step: 3, hits: 'delete contract/intro/closing.md' },
    {
      how: 'refuse',
      step: 4,
      hits: 'truncate contract/RC5.yaml',
      marks: { 'one revision': deletedStillListed },
    },
    {
      how: 'refuse',
      step: 5,
      hits: 'write contract/RC5.yaml',
      marks: { 'touched files': emptyManifest, 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 6,
      hits: 'truncate .git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2',
    },
    {
      how: 'refuse',
      step: 9,
      hits: 'write .git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 10, hits: 'truncate .git/index' },
    { how: 'refuse', step: 11, hits: 'write .git/index' },
    { how: 'kill', step: 2, hits: 'write contract/intro/opening.md' },
    {
      how: 'kill',
      step: 3,
      hits: 'delete contract/intro/closing.md',
      marks: { 'one revision': deletedStillListed },
    },
    {
      how: 'kill',
      step: 5,
      hits: 'write contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 9,
      hits: 'write .git/objects/24/79cf59d8f28bdaaa66b416735dc02d30cbe0b2',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 13, hits: 'write .git/index' },
  ],
  commit: [
    { how: 'refuse', step: 1, hits: 'truncate contract/intro/opening.md' },
    {
      how: 'refuse',
      step: 2,
      hits: 'write contract/intro/opening.md',
      marks: { 'touched files': emptySlide },
    },
    {
      how: 'refuse',
      step: 3,
      hits: 'truncate contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 4,
      hits: 'write contract/RC5.yaml',
      marks: { 'touched files': emptyManifest, 'one revision': unstaged },
    },
    {
      how: 'refuse',
      step: 5,
      hits: 'truncate .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
    },
    {
      how: 'refuse',
      step: 8,
      hits: 'write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'refuse', step: 9, hits: 'truncate .git/index' },
    { how: 'refuse', step: 10, hits: 'write .git/index' },
    {
      how: 'refuse',
      step: 11,
      hits: 'truncate .git/objects/28/ac244026a7b56d1b4a4d3b2d465b0fb74720e3',
    },
    { how: 'refuse', step: 27, hits: 'truncate .git/refs/heads/main' },
    { how: 'refuse', step: 28, hits: 'write .git/refs/heads/main' },
    {
      how: 'kill',
      step: 2,
      hits: 'write contract/intro/opening.md',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 4,
      hits: 'write contract/RC5.yaml',
      marks: { 'one revision': unstaged },
    },
    {
      how: 'kill',
      step: 8,
      hits: 'write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5',
      marks: { 'one revision': unstaged },
    },
    { how: 'kill', step: 10, hits: 'write .git/index' },
    {
      how: 'kill',
      step: 26,
      hits: 'write .git/objects/d1/aa5e3f7210aeb0207102f97ea7a68f737ec3e7',
    },
    { how: 'kill', step: 28, hits: 'write .git/refs/heads/main' },
  ],
};

for (const scenario of Object.values(scenarios)) {
  describeMatrix(scenario, desktopMatrix[scenario.id]);
}
