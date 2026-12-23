import {
  completedSaveProblems,
  ContractRun,
  cutShortObjects,
  describeStep,
  fixtureAuthor,
  fixtureBranch,
  fixtureFiles,
  fixturePaths,
  gitBlobId,
  Injection,
  Marks,
  objectSubjects,
  outcomeNames,
  outcomes,
  parsePoint,
  pointName,
  ProjectFiles,
  ProjectSnapshot,
  reachProblems,
  receiptProblems,
  requiredInjections,
  Revisions,
  saveTime,
  SaveReceipt,
  Scenario,
  scenarios,
  snapshotProject,
  stableReopenProblems,
  StorageStep,
  unmarkedProblems,
} from '@rapid-cmi5/storage-contract';
import { ChildProcess, fork } from 'child_process';
import { build } from 'esbuild';
import fs from 'fs';
import git from 'isomorphic-git';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { desktopMatrix } from './fileSystem.contract.marks';

// The desktop editor saves through the main process: the window asks
// ElectronFsHandler to write, move, remove and stage each file, and the
// handler works on the disk with Node's file system and isomorphic-git. This
// spec runs the handler from this folder in a process of its own on a real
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
  method:
    | 'writeFile'
    | 'rename'
    | 'rm'
    | 'getStatus'
    | 'setGitConfig'
    | 'gitAdd'
    | 'gitRemove'
    | 'gitCommit';
  args: (string | Uint8Array)[];
}

/** What the parent asks of one handler process. */
interface Request {
  root: string;
  calls: HandlerCall[];
  injection: Injection | null;
  /** Open the project instead of saving: read the manifest and the Git status. */
  open: boolean;
  /** The file the process writes its report to before it exits or is killed. */
  reportFile: string;
}

/** What a handler process reports before it exits or is killed. */
interface Report {
  steps: StorageStep[];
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
  describeStep,
  saveTime,
  repository,
}: {
  ElectronFsHandler: new (
    isTestMode: boolean,
  ) => Record<string, (...args: unknown[]) => Promise<unknown>>;
  fs: typeof import('fs');
  path: typeof import('path');
  describeStep: (step: StorageStep) => string;
  saveTime: string;
  repository: string;
}) {
  process.once(
    'message',
    async ({ root, calls, injection, open, reportFile }: Request) => {
      // Commits record the time, and the contract compares them across runs.
      Date.now = () => Date.parse(saveTime);
      const report: Report = { steps: [], failure: null };
      const inside = (target: unknown): target is string =>
        typeof target === 'string' &&
        !path.relative(root, path.resolve(target)).startsWith('..');
      const relative = (target: string) =>
        path.relative(root, path.resolve(target)).split(path.sep).join('/');
      // Each Node call that changes the project is one storage step, named by
      // its action and path and counted by how often a step of that name came
      // before. A call that fails on its own changes nothing and is no step.
      const step = async <T>(
        action: StorageStep['action'],
        target: string,
        run: () => Promise<T>,
        from?: string,
      ) => {
        const taken: StorageStep = { action, path: relative(target) };
        if (from) taken.from = relative(from);
        const name = describeStep(taken);
        const occurrence =
          report.steps.filter((earlier) => describeStep(earlier) === name)
            .length + 1;
        const hit = (how: Injection['how']) =>
          injection?.how === how &&
          injection.step === name &&
          injection.occurrence === occurrence;
        if (hit('refuse')) {
          report.steps.push({ ...taken, refused: true });
          throw Object.assign(
            new Error(`EIO: i/o error, ${action} '${target}'`),
            { code: 'EIO' },
          );
        }
        const result = await run();
        report.steps.push(taken);
        // The report is written at once and the process killed in the same
        // turn, so no other call of the save runs after the step.
        if (hit('kill')) {
          fs.writeFileSync(reportFile, JSON.stringify(report));
          process.kill(process.pid, 'SIGKILL');
        }
        return result;
      };
      const promises = fs.promises;
      const original = { ...promises };
      // Each wrapper replaces the method on the module that the handler and
      // isomorphic-git call through, so the replacement is set as a property.
      const replace = (name: keyof typeof promises, value: unknown) =>
        Object.defineProperty(promises, name, { value, configurable: true });
      // A write is two steps, so that a refusal or a kill can fall between
      // cutting the file short and writing its bytes, as a full disk or a crash
      // does. A write into a missing folder fails on its own.
      replace(
        'writeFile',
        async (
          file: Parameters<typeof promises.writeFile>[0],
          data: Parameters<typeof promises.writeFile>[1],
          options?: Parameters<typeof promises.writeFile>[2],
        ) => {
          if (!inside(file) || !fs.existsSync(path.dirname(file)))
            return original.writeFile(file, data, options);
          await step('truncate', file, async () =>
            (await original.open(file, 'w')).close(),
          );
          return step('write', file, () =>
            original.writeFile(file, data, options),
          );
        },
      );
      // Creating a folder lists it in its parent, so the first folder that is
      // missing names the step.
      replace(
        'mkdir',
        async (folder: string, options?: import('fs').MakeDirectoryOptions) => {
          let missing = folder;
          while (!fs.existsSync(path.dirname(missing)))
            missing = path.dirname(missing);
          if (
            !inside(folder) ||
            fs.existsSync(folder) ||
            (missing !== folder && !options?.recursive)
          )
            return original.mkdir(folder, options);
          return step('listing', missing, () =>
            original.mkdir(folder, options),
          );
        },
      );
      replace('rename', async (from: string, to: string) =>
        inside(to) && fs.existsSync(from)
          ? step('rename', to, () => original.rename(from, to), from)
          : original.rename(from, to),
      );
      replace('rm', async (target: string, options?: import('fs').RmOptions) =>
        inside(target) && fs.existsSync(target)
          ? step('delete', target, () => original.rm(target, options))
          : original.rm(target, options),
      );
      replace('unlink', async (target: string) =>
        inside(target) && fs.existsSync(target)
          ? step('delete', target, () => original.unlink(target))
          : original.unlink(target),
      );
      replace(
        'rmdir',
        async (target: string, options?: import('fs').RmDirOptions) =>
          inside(target) && fs.existsSync(target)
            ? step('delete', target, () => original.rmdir(target, options))
            : original.rmdir(target, options),
      );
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
      fs.writeFileSync(reportFile, JSON.stringify(report));
      process.exit(0);
    },
  );
}

let handlerFolder: string | undefined;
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
          describeStep: ${describeStep.toString()},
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
    handlerFolder = fs.mkdtempSync(
      path.join(os.tmpdir(), 'rc5-contract-handler-'),
    );
    const file = path.join(handlerFolder, 'handler.js');
    fs.writeFileSync(file, outputFiles[0].text);
    return file;
  });
  return handlerScript;
}

afterAll(() => {
  if (handlerFolder) fs.rmSync(handlerFolder, { recursive: true, force: true });
});

/** Runs one handler process and returns its report and how it ended. */
async function runHandler(
  userData: string,
  request: Omit<Request, 'reportFile'>,
) {
  const child: ChildProcess = fork(await buildHandlerProcess(), [], {
    env: { ...process.env, RC5_USER_DATA: userData },
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  const reportFile = path.join(userData, 'report.json');
  fs.rmSync(reportFile, { force: true });
  const signal = await new Promise<NodeJS.Signals | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (_code, signal) => resolve(signal));
    child.send({ ...request, reportFile });
  });
  if (!fs.existsSync(reportFile))
    throw new Error('The handler process wrote no report.');
  const report: Report = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
  return { report, signal };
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

const inflate = (bytes: Uint8Array) => new Uint8Array(zlib.inflateSync(bytes));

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
  return snapshotProject(files, gitDirectory, inflate);
}

const at = (file: string) => `${repository}/${file}`;
const changed = (file: string, bytes: Uint8Array) =>
  Buffer.compare(Buffer.from(bytes), Buffer.from(fixtureFiles[file] ?? [])) !==
  0;

/**
 * The calls the window makes for a scenario: it writes the slides and other
 * files, moves a renamed slide after writing it at its old path, removes the
 * deleted ones and writes the manifest last, then stages each file whose
 * bytes changed and commits when the author asked to.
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
  const write = ([file, bytes]: [string, Uint8Array]): HandlerCall =>
    // The editor writes a renamed slide at the path it had, then moves it.
    scenario.id === 'slide-rename' && file === fixturePaths.revisedSlide
      ? { method: 'writeFile', args: [at(fixturePaths.firstSlide), bytes] }
      : { method: 'writeFile', args: [at(file), bytes] };
  const calls: HandlerCall[] = written
    .filter((entry) => !isManifest(entry))
    .map(write);
  if (scenario.id === 'slide-rename') {
    calls.push({
      method: 'rename',
      args: [at(fixturePaths.firstSlide), at(fixturePaths.revisedSlide)],
    });
  } else {
    calls.push(
      ...scenario.removed.map(
        (file): HandlerCall => ({ method: 'rm', args: [at(file)] }),
      ),
    );
  }
  calls.push(...written.filter(isManifest).map(write));
  if (scenario.stages) {
    // The editor reads the status of the project to choose what it stages.
    // Reading it stores the new file times of files that were rewritten
    // unchanged, which writes the index before anything is staged.
    calls.push({ method: 'getStatus', args: [repository] });
    for (const [file, bytes] of written) {
      if (changed(file, bytes))
        calls.push({ method: 'gitAdd', args: [repository, file] });
    }
    for (const file of scenario.removed)
      calls.push({ method: 'gitRemove', args: [repository, file] });
  }
  if (scenario.commits) {
    // The editor stores the author in the project's Git settings first.
    calls.push(
      {
        method: 'setGitConfig',
        args: [repository, 'user.name', fixtureAuthor.name],
      },
      {
        method: 'setGitConfig',
        args: [repository, 'user.email', fixtureAuthor.email],
      },
    );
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

/** Runs each task with at most `limit` running at once, keeping each one's error to itself. */
async function settleEach<T>(tasks: (() => Promise<T>)[], limit: number) {
  const results: PromiseSettledResult<T>[] = [];
  let next = 0;
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await tasks[i]() };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: limit }, worker));
  return results;
}

function describeMatrix(scenario: Scenario, points: Record<string, Marks>) {
  describe(`desktop, ${scenario.title}`, () => {
    let control: DesktopRun;
    let revisions: Revisions;
    const runs = new Map<string, DesktopRun | Error>();

    beforeAll(async () => {
      control = await runScenario(scenario, null);
      revisions = { before: control.before, after: control.reopened[0] };
      const names = Object.keys(points);
      const settled = await settleEach(
        names.map((name) => () => runScenario(scenario, parsePoint(name))),
        16,
      );
      settled.forEach((result, i) =>
        runs.set(
          names[i],
          result.status === 'fulfilled'
            ? result.value
            : new Error(`The run of this injection failed: ${result.reason}`),
        ),
      );
    }, 240_000);

    /** The run of one point, or a harness failure that fails its case outside any mark. */
    const runOf = (name: string) => {
      const run = runs.get(name);
      if (!run) throw new Error('The run of this injection is missing.');
      if (run instanceof Error) throw run;
      return run;
    };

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
      expect(Object.keys(points).sort()).toEqual(
        requiredInjections(control.steps).map(pointName).sort(),
      );
    });

    for (const [name, marks] of Object.entries(points)) {
      const injection = parsePoint(name);
      it(`${name}: the injection hits that step`, () => {
        const run = runOf(name);
        expect(
          reachProblems(control.steps, run.steps, injection, gitDirectory),
        ).toEqual([]);
        expect(run.signal).toBe(injection.how === 'kill' ? 'SIGKILL' : null);
      });
      for (const outcome of outcomeNames) {
        if (outcome === 'receipt' && injection.how === 'kill') continue;
        const { title, problems } = outcomes[outcome];
        const marked = marks[outcome] ?? {};
        const found = () =>
          problems(scenario, runOf(name), revisions, gitDirectory);
        it(`${name}: ${title}`, () => {
          expect(unmarkedProblems(found(), marked)).toEqual([]);
        });
        for (const [subject, loss] of Object.entries(marked)) {
          // Jest's failing test is the expected failure: it fails the run
          // when the loss it names is no longer there. A run that failed in
          // the harness returns here without throwing, so that the case
          // fails instead of passing as the expected loss.
          it.failing(`${name}: ${title}, ${subject} (${loss})`, () => {
            const run = runs.get(name);
            if (!run || run instanceof Error) return;
            expect(
              problems(scenario, run, revisions, gitDirectory).filter(
                (problem) => problem.subject === subject,
              ),
            ).toEqual([]);
          });
        }
      }
    }
  });
}

for (const scenario of Object.values(scenarios)) {
  describeMatrix(scenario, desktopMatrix[scenario.id]);
}

// The harnesses rely on the contract's own checks to notice a run that went
// wrong, so these cases hand them runs with one thing wrong.
describe('the checks of the contract', () => {
  const file = (digit: string) => `${digit.repeat(2)}/${digit.repeat(38)}`;
  const objectPath = (digit: string) =>
    `${gitDirectory}/objects/${file(digit)}`;

  describe('notice a branch that the commit does not move', () => {
    const scenario = scenarios.commit;
    const unrelated = `${gitDirectory}/refs/heads/unrelated`;
    const withBranch = (snapshot: ProjectSnapshot): ProjectSnapshot => ({
      ...snapshot,
      entries: { ...snapshot.entries, [unrelated]: btoa('invalid') },
    });
    let control: DesktopRun;
    let revisions: Revisions;

    beforeAll(async () => {
      control = await runScenario(scenario, null);
      revisions = { before: control.before, after: control.reopened[0] };
    });

    test('after a completed commit', () => {
      const after = withBranch(revisions.after);
      expect(
        completedSaveProblems(scenario, { ...revisions, after }, gitDirectory),
      ).toEqual([expect.stringContaining(unrelated)]);
    });

    test('after an interrupted commit', () => {
      const run = {
        ...control,
        reopened: [withBranch(revisions.before), withBranch(revisions.after)],
      };
      expect(
        outcomes.untouched
          .problems(scenario, run, revisions, gitDirectory)
          .map(({ subject }) => subject),
      ).toEqual(Array(2).fill(expect.stringContaining(`${unrelated} is at `)));
    });
  });

  test('notice a commit whose files and index are still the old ones', async () => {
    const scenario = scenarios.commit;
    const control = await runScenario(scenario, null);
    const revisions = { before: control.before, after: control.reopened[0] };
    const { before, after } = revisions;
    const isGit = ([file]: [string, unknown]) =>
      file.startsWith(`${gitDirectory}/`);
    const ahead: ProjectSnapshot = {
      ...before,
      entries: {
        ...before.entries,
        ...Object.fromEntries(Object.entries(after.entries).filter(isGit)),
      },
      git: after.git,
    };
    const run = { ...control, receipt: null, reopened: [ahead, ahead] };
    const subject = `${fixturePaths.firstSlide} from before the save, the index from before the save, HEAD from the save`;
    expect(
      outcomes['one revision']
        .problems(scenario, run, revisions, gitDirectory)
        .map((problem) => problem.subject),
    ).toEqual([subject, subject]);
    // The files and the index of the save may still wait for its commit.
    const waiting = { ...after, git: before.git };
    expect(
      outcomes['one revision'].problems(
        scenario,
        { ...run, reopened: [waiting] },
        revisions,
        gitDirectory,
      ),
    ).toEqual([]);
  });

  test('tell a missing, an empty and a damaged file apart at one path', () => {
    const slide = fixturePaths.firstSlide;
    const holding = (entries: ProjectSnapshot['entries']): ProjectSnapshot => ({
      entries,
      index: {},
      indexDamage: null,
      git: { head: null, headDamage: null, objects: {}, commit: null },
    });
    const revisions = {
      before: holding({ [slide]: btoa('old') }),
      after: holding({ [slide]: btoa('new') }),
    };
    const damaged = [{}, { [slide]: '' }, { [slide]: btoa('garbage') }];
    const run = {
      before: revisions.before,
      receipt: null,
      openings: [],
      reopened: damaged.map(holding),
      steps: [],
    };
    expect(
      outcomes.whole
        .problems(scenarios['slide-edit'], run, revisions, gitDirectory)
        .map(({ subject }) => subject),
    ).toEqual([
      `${slide} is missing`,
      `${slide} is empty`,
      `${slide} is at ${gitBlobId(new TextEncoder().encode('garbage')).slice(0, 7)}`,
    ]);
  });

  describe('notice a run that is not the one its point names', () => {
    const slide: StorageStep = {
      action: 'write',
      path: fixturePaths.firstSlide,
      requests: ['put 16 bytes'],
    };
    const refused = { ...slide, refused: true };
    const object: StorageStep = { action: 'write', path: objectPath('a') };
    const unknown = { ...object, path: objectPath('b') };
    function problems(how: Injection['how'], ...run: StorageStep[]) {
      return reachProblems(
        [slide, object],
        run,
        { how, step: describeStep(slide), occurrence: 1 },
        gitDirectory,
      );
    }

    test('but accept the one it names', () => {
      expect(problems('refuse', refused, object)).toEqual([]);
      expect(problems('kill', slide, object)).toEqual([]);
    });

    for (const requests of [
      ['put 1 bytes'],
      ['put 16 bytes', 'put 744 bytes'],
    ]) {
      test(`when its step asks to ${requests.join(' and ')}`, () => {
        expect(problems('refuse', { ...refused, requests })).toEqual([
          expect.stringContaining('instead of put 16 bytes'),
        ]);
      });
    }

    test('when it writes an unknown object after a refusal', () => {
      expect(problems('refuse', refused, unknown)).toEqual([
        expect.stringContaining(unknown.path),
      ]);
    });

    test('when it writes an unknown object after a kill', () => {
      expect(problems('kill', slide, unknown)).toEqual([
        expect.stringContaining(unknown.path),
      ]);
    });
  });

  test('expect the loss of each object a run cut short apart from its swap file', () => {
    const [begun, streaming, published] = ['a', 'b', 'c'].map(objectPath);
    const steps: StorageStep[] = [
      { action: 'listing', path: begun },
      { action: 'listing', path: streaming },
      { action: 'open', path: streaming },
      { action: 'write', path: streaming, buffered: true },
      { action: 'listing', path: published },
      { action: 'open', path: published },
      { action: 'write', path: published, buffered: true },
      { action: 'commit', path: published },
      { action: 'commit', path: streaming, refused: true },
    ];
    const bytes = new TextEncoder().encode('object');
    const after: ProjectSnapshot = {
      entries: { [streaming]: btoa('object') },
      index: {},
      indexDamage: null,
      git: { head: null, headDamage: null, objects: {}, commit: null },
    };
    const cut = (how: Injection['how'], taken = steps) =>
      Object.fromEntries(cutShortObjects(taken, how, after, gitDirectory));
    const [first, second] = ['a', 'b'].map((digit) =>
      objectSubjects(file(digit)),
    );
    const begunObjects = {
      [first.object]: `${first.object} is empty`,
      [second.object]: `${second.object} is empty`,
    };
    expect(cut('kill')).toEqual({
      ...begunObjects,
      [second.swap]: `${second.swap} is at ${gitBlobId(bytes).slice(0, 7)}`,
    });
    // A stream that was opened and not written to has an empty swap file.
    expect(cut('kill', steps.slice(0, 3))).toEqual({
      ...begunObjects,
      [second.swap]: `${second.swap} is empty`,
    });
    // A browser that closes removes the swap files of its open streams.
    expect(cut('refuse')).toEqual(begunObjects);
  });
});
