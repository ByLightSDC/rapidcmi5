import {
  completedSaveProblems,
  ContractRun,
  cutShortObjects,
  describeStep,
  dialogFailure,
  fixtureAuthor,
  fixtureBranch,
  fixtureFiles,
  fixturePaths,
  gitBlobId,
  Injection,
  Marks,
  objectSubjects,
  Outcome,
  outcomes,
  parsePoint,
  pointName,
  ProjectSnapshot,
  reachProblems,
  receiptProblems,
  requiredInjections,
  Revisions,
  saveTime,
  SaveReceipt,
  Scenario,
  scenarios,
  stableReopenProblems,
  StorageStep,
  wrongOutcomes,
} from '@rapid-cmi5/storage-contract';
import { ChildProcess, fork } from 'child_process';
import { build } from 'esbuild';
import fs from 'fs';
import git from 'isomorphic-git';
import os from 'os';
import path from 'path';
import { desktopMatrix } from './fileSystem.contract.marks';
import {
  allowKeptLocks,
  changedLocks,
  gitDirectory,
  ownerRecord,
  readProject,
  readStepLog,
  StepLog,
  StepOptions,
  uniquePart,
  unnamedChanges,
} from './fileSystem.contract.steps';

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

const repository = '/localFileSystem/contract-project';

/** A call the window makes to the handler, by method name and arguments. */
interface HandlerCall {
  method:
    | 'openProject'
    | 'readFile'
    | 'writeFile'
    | 'rename'
    | 'rm'
    | 'getStatus'
    | 'setGitConfig'
    | 'gitAdd'
    | 'gitStage'
    | 'readReview'
    | 'finishCommit'
    | 'gitCommit';
  args: (string | string[] | Uint8Array)[];
}

/** What the parent asks of one process. */
interface Request {
  steps: StepOptions;
  calls: { method: string; args: HandlerCall['args'] }[];
  /** The file the process writes its result to before it exits, which a killed one never does. */
  resultFile: string;
}

/** How the calls of a process ended. */
interface Result {
  /** The first call that failed, as the window would show it, or null. */
  failure: string | null;
  /** This records what the window can say when staging fails after the files were saved. */
  staging: 'unstaged' | 'staging-uncertain' | null;
}

/**
 * The source of a process that names its storage steps and then makes the
 * calls it is sent, one after another. `target` is the expression whose
 * methods they are, evaluated once the steps are named.
 */
const processSource = (imports: string, target: string) => `
  import fs from 'fs';
  import { nameStorageSteps } from './fileSystem.contract.steps';
  ${imports}

  process.once('message', async ({ steps, calls, resultFile }) => {
    nameStorageSteps(undefined, steps);
    const target = ${target};
    let failure = null;
    let status;
    let staging = null;
    let shown = [];
    for (const { method, args } of calls) {
      try {
        // Changes commits the review that it has shown.
        const result = await target[method](
          ...args,
          ...(method === 'gitCommit' ? shown : []),
        );
        if (method === 'getStatus') status = result;
        if (method === 'readReview') shown = [result];
      } catch (error) {
        // The project opens all the same, and the next commit tries it again.
        if (method === 'finishCommit') continue;
        failure = error instanceof Error ? error.message : String(error);
        // The window checks for a partial or completed write before reporting a refusal.
        if (method === 'getStatus') staging = 'staging-uncertain';
        if (method === 'gitAdd' || method === 'gitStage') {
          const current = await target.getStatus(args[0]).catch(() => null);
          staging = status && JSON.stringify(current) === JSON.stringify(status)
            ? 'unstaged'
            : 'staging-uncertain';
        }
        break;
      }
    }
    fs.writeFileSync(resultFile, JSON.stringify({ failure, staging }));
    process.exit(0);
  });
`;

const handlerSource = processSource(
  `import { ElectronFsHandler } from './fileSystem';`,
  'new ElectronFsHandler(false)',
);

let scriptFolder: string | undefined;
const scripts = new Map<string, Promise<string>>();

/**
 * Builds a process from this folder's sources. The Electron app and the
 * modules the save does not use are replaced as in the unit tests beside it,
 * and isomorphic-git and Node's file system are real.
 */
function buildProcess(source: string) {
  const known = scripts.get(source);
  if (known) return known;
  const built = build({
    stdin: {
      contents: source,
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
            '@rapid-cmi5/cmi5-build-common': `
              export const RC5_FILENAME = 'RC5.yaml';
              export const slideFileFinder = () => () => undefined;
              export const sortProjectMetas = (metas) => metas;
              export const hasCredentials = () => false;
              export const serverOfRemote = () => '';
              export const generateBlockId = () => '';
              export const getLessonId = () => '';`,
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
    scriptFolder ??= fs.mkdtempSync(
      path.join(os.tmpdir(), 'rc5-contract-handler-'),
    );
    const file = path.join(scriptFolder, `process-${scripts.size}.js`);
    fs.writeFileSync(file, outputFiles[0].text);
    return file;
  });
  scripts.set(source, built);
  return built;
}

afterAll(() => {
  if (scriptFolder) fs.rmSync(scriptFolder, { recursive: true, force: true });
});

/** Runs one process and returns its steps, its result and how it ended. */
async function runProcess(
  source: string,
  userData: string,
  {
    root,
    injection,
    calls,
  }: Pick<StepOptions, 'root' | 'injection'> & Pick<Request, 'calls'>,
) {
  const child: ChildProcess = fork(await buildProcess(source), [], {
    env: { ...process.env, RC5_USER_DATA: userData },
    serialization: 'advanced',
    stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
  });
  const log = path.join(userData, 'steps.json');
  const resultFile = path.join(userData, 'result.json');
  for (const file of [log, resultFile]) fs.rmSync(file, { force: true });
  const request: Request = {
    steps: {
      root,
      injection,
      log,
      time: saveTime,
      unique: uniquePart,
      ignored: ownerRecord,
    },
    calls,
    resultFile,
  };
  const signal = await new Promise<NodeJS.Signals | null>((resolve, reject) => {
    child.once('error', reject);
    child.once('close', (_code, signal) => resolve(signal));
    child.send(request);
  });
  const { steps, faults } = readStepLog(log);
  if (signal) return { steps, faults, failure: null, staging: null, signal };
  if (!fs.existsSync(resultFile))
    throw new Error('The process wrote no result.');
  const { failure, staging }: Result = JSON.parse(
    fs.readFileSync(resultFile, 'utf8'),
  );
  return { steps, faults, failure, staging, signal };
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
  if (scenario.isOnDisk)
    return [{ method: 'readReview', args: [repository] }, ...commitCalls()];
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
    // Reading it leaves the index alone, so it adds no step to the save.
    calls.push({ method: 'getStatus', args: [repository] });
    const added = written
      .filter(([file, bytes]) => changed(file, bytes))
      .map(([file]) => file);
    // A pasted image is staged alone, and the Save Files dialog stages all of
    // its files with one call.
    calls.push(
      scenario.id === 'image-paste'
        ? { method: 'gitAdd', args: [repository, ...added] }
        : {
            method: 'gitStage',
            args: [repository, added, [...scenario.removed]],
          },
    );
  }
  if (scenario.commits) calls.push(...commitCalls());
  return calls;
}

/** The editor stores the author in the project's Git settings and then commits. */
const commitCalls = (): HandlerCall[] => [
  {
    method: 'setGitConfig',
    args: [repository, 'user.name', fixtureAuthor.name],
  },
  {
    method: 'setGitConfig',
    args: [repository, 'user.email', fixtureAuthor.email],
  },
  {
    method: 'gitCommit',
    args: [
      repository,
      `File: ${fixturePaths.firstSlide}, Operation: Edit`,
      fixtureAuthor.name,
      fixtureAuthor.email,
    ],
  },
];

/** What opening the project asks first: the project, its manifest, the end of an interrupted commit and the Git status. */
const openingCalls: HandlerCall[] = [
  { method: 'openProject', args: [path.posix.basename(repository)] },
  { method: 'readFile', args: [at(fixturePaths.manifest)] },
  { method: 'finishCommit', args: [repository] },
  { method: 'getStatus', args: [repository] },
];

/**
 * What the window tells the author once its calls have ended. Only the Save
 * Files dialog says that the files could not be staged. A pasted image that
 * cannot be staged is reported as an upload that failed.
 */
function windowReceipt(
  scenario: Scenario,
  { failure, staging }: Result,
): SaveReceipt {
  if (!failure)
    return { state: 'saved', message: 'every handler call resolved' };
  return {
    state: scenario.id === 'image-paste' ? 'failed' : (staging ?? 'failed'),
    message: failure,
  };
}

interface DesktopRun extends ContractRun {
  faults: StepLog['faults'];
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
    if (scenario.isOnDisk) {
      for (const file of scenario.removed) fs.rmSync(path.join(root, file));
      for (const [file, bytes] of Object.entries(scenario.written))
        fs.writeFileSync(path.join(root, file), bytes);
    }
    const before = readProject(root);
    const { steps, faults, signal, ...result } = await runProcess(
      handlerSource,
      userData,
      { root, calls: windowCalls(scenario), injection },
    );
    const receipt =
      signal === 'SIGKILL' ? null : windowReceipt(scenario, result);
    const left = readProject(root);
    faults.push(...unnamedChanges(before, left, steps));
    const openings: (string | null)[] = [];
    const reopened = [];
    for (let i = 0; i < 2; i++) {
      const opened = await runProcess(handlerSource, userData, {
        root,
        calls: openingCalls,
        injection: null,
      });
      openings.push(opened.failure);
      reopened.push(readProject(root));
    }
    faults.push(...changedLocks(left, reopened));
    return {
      before,
      receipt,
      openings,
      reopened,
      steps,
      faults,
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
      // Each run is a process of its own. More of them than cores would only
      // keep the tests of other projects waiting on a small machine.
      const settled = await settleEach(
        names.map((name) => () => runScenario(scenario, parsePoint(name))),
        Math.min(16, os.availableParallelism()),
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
      expect(control.faults).toEqual([]);
      expect(control.receipt?.state).toBe('saved');
      expect(control.openings).toEqual([null, null]);
      expect(completedSaveProblems(scenario, revisions, gitDirectory)).toEqual(
        [],
      );
      expect(stableReopenProblems(control.reopened)).toEqual([]);
      expect(
        receiptProblems(scenario, control, revisions, gitDirectory),
      ).toEqual([]);
    });

    it('the matrix interrupts the save at every point the contract requires', () => {
      expect(Object.keys(points).sort()).toEqual(
        requiredInjections(control.steps).map(pointName).sort(),
      );
    });

    for (const [name, marks] of Object.entries(points)) {
      const injection = parsePoint(name);
      it(`${name}: hits that step and loses only what is marked`, () => {
        const run = runOf(name);
        const found = (outcome: Outcome) =>
          outcomes[outcome].problems(scenario, run, revisions, gitDirectory);
        // A kill may leave a lock behind, which is no change of the project.
        const unmarked = (outcome: Outcome) =>
          outcome === 'untouched' && injection.how === 'kill'
            ? outcomes[outcome].problems(
                scenario,
                run,
                allowKeptLocks(run, revisions),
                gitDirectory,
              )
            : found(outcome);
        expect({
          faults: run.faults,
          reach: reachProblems(
            control.steps,
            run.steps,
            injection,
            gitDirectory,
          ),
          signal: run.signal,
          outcomes: wrongOutcomes(marks, injection.how, unmarked, found),
        }).toEqual({
          faults: [],
          reach: [],
          signal: injection.how === 'kill' ? 'SIGKILL' : null,
          outcomes: [],
        });
      });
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

  test('notice a note of the staged files that is wrong or cut short', async () => {
    const scenario = scenarios['slide-edit'];
    const control = await runScenario(scenario, null);
    const revisions = { before: control.before, after: control.reopened[0] };
    const note = `${gitDirectory}/rapid-staged.json`;
    const withNote = (text: string): ProjectSnapshot => ({
      ...revisions.after,
      entries: { ...revisions.after.entries, [note]: btoa(text) },
    });
    const wrong = withNote('{"version":1,"branch":"main","files":[]}');
    const cutShort = withNote('{"version":1,"bra');

    expect(
      completedSaveProblems(
        scenario,
        { ...revisions, after: wrong },
        gitDirectory,
      ),
    ).toEqual([expect.stringContaining(note)]);
    expect(
      outcomes.untouched
        .problems(
          scenario,
          { ...control, reopened: [cutShort, revisions.after] },
          revisions,
          gitDirectory,
        )
        .map(({ subject }) => subject),
    ).toEqual([expect.stringContaining(`${note} is at `)]);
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

  describe('accept files that wait to be staged', () => {
    const scenario = scenarios['slide-edit'];
    const slide = fixturePaths.firstSlide;
    const mixture = `${slide} from the save, the index from before the save`;
    let control: DesktopRun;
    let revisions: Revisions;
    /** The files of the save with the index from before it. */
    let waiting: ProjectSnapshot;

    beforeAll(async () => {
      control = await runScenario(scenario, null);
      const { before } = control;
      const after = control.reopened[0];
      revisions = { before, after };
      waiting = {
        ...after,
        index: before.index,
        indexBytes: before.indexBytes,
      };
    });

    function subjects(
      outcome: 'one revision' | 'index' | 'receipt',
      state: SaveReceipt['state'],
      reopened: ProjectSnapshot,
    ) {
      const run: DesktopRun = {
        ...control,
        receipt: { state, message: 'told' },
        reopened: [reopened],
      };
      return outcomes[outcome]
        .problems(scenario, run, revisions, gitDirectory)
        .map(({ subject }) => subject);
    }

    test('when the author was told so', () => {
      expect(subjects('one revision', 'unstaged', waiting)).toEqual([]);
      expect(subjects('receipt', 'unstaged', waiting)).toEqual([]);
    });

    test('but not when the author was told something else', () => {
      expect(subjects('one revision', 'failed', waiting)).toEqual([mixture]);
      expect(subjects('one revision', 'saved', waiting)).toEqual([mixture]);
    });

    test('checks saved files but makes no index promise when staging is uncertain', () => {
      const { state } = dialogFailure(
        'Your files are saved. Could not confirm which files were staged in Git. Reload the page, then look at Changes before committing.',
      );
      expect(subjects('receipt', state, revisions.before)).toEqual([
        expect.stringContaining(`${slide} is at `),
      ]);
      expect(state).toBe('staging-uncertain');
      expect(
        windowReceipt(scenario, {
          failure: 'Status changed',
          staging: 'staging-uncertain',
        }).state,
      ).toBe(state);
      expect(subjects('receipt', state, waiting)).toEqual([]);
      expect(subjects('receipt', state, revisions.after)).toEqual([]);
    });

    test('but not when the complete new index is present', () => {
      expect(subjects('receipt', 'unstaged', revisions.after)).toEqual([
        'the original index or HEAD is missing, damaged or changed',
      ]);
    });

    test('but not when the index was written again with the same entries', () => {
      const rewritten = { ...waiting, indexBytes: btoa('other times') };
      expect(subjects('one revision', 'unstaged', rewritten)).toEqual([
        mixture,
      ]);
    });

    test('but not when HEAD moved', () => {
      const git = { ...waiting.git, head: 'f'.repeat(40) };
      expect(subjects('receipt', 'unstaged', { ...waiting, git })).toHaveLength(
        1,
      );
      expect(subjects('one revision', 'unstaged', { ...waiting, git })).toEqual(
        [mixture],
      );
    });

    test('but not when the index is damaged', () => {
      const damaged = {
        ...waiting,
        index: {},
        indexBytes: '',
        indexDamage: 'the index has 0 bytes',
      };
      expect(subjects('index', 'unstaged', damaged)).toEqual([
        'the index: the index has 0 bytes',
      ]);
    });

    test('but not when a file of the save is still the old one', () => {
      expect(subjects('receipt', 'unstaged', revisions.before)).toEqual([
        expect.stringContaining(`${slide} is at `),
      ]);
    });
  });

  test('tell a missing, an empty and a damaged file apart at one path', () => {
    const slide = fixturePaths.firstSlide;
    const holding = (entries: ProjectSnapshot['entries']): ProjectSnapshot => ({
      entries,
      index: {},
      indexBytes: null,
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

    test('allows cleanup only of the new unpublished object whose stream was refused', () => {
      const listing: StorageStep = { action: 'listing', path: object.path };
      const commit: StorageStep = { action: 'commit', path: object.path };
      const failed = { ...commit, refused: true };
      const remove: StorageStep = { action: 'delete', path: object.path };
      const git: ProjectSnapshot['git'] = {
        head: null,
        headDamage: null,
        objects: {},
        commit: null,
      };
      const check = (
        run: StorageStep[],
        before: ProjectSnapshot['entries'] = {},
        entries: ProjectSnapshot['entries'] = {},
      ) =>
        reachProblems(
          [listing, commit],
          run,
          { how: 'refuse', step: describeStep(commit), occurrence: 1 },
          gitDirectory,
          {
            before,
            reopened: [
              { entries: {}, git },
              { entries, git },
            ],
          },
        );
      expect(check([listing, failed, remove])).toEqual([]);
      expect(
        check([listing, failed, remove], { [object.path]: 'existing' }),
      ).not.toEqual([]);
      expect(
        check([listing, failed, remove], {}, { [object.path]: '' }),
      ).not.toEqual([]);
      expect(check([failed, remove])).not.toEqual([]);
      expect(
        check([listing, failed, { ...remove, path: unknown.path }]),
      ).not.toEqual([]);
      expect(check([listing, failed, commit, remove])).not.toEqual([]);
      expect(check([listing, failed, remove, remove])).not.toEqual([]);
    });

    describe('when it removes an object', () => {
      const temporaryPath = (digit: string) =>
        `${objectPath(digit).replace(/(?=[^/]+$)/, '.rc5-tmp-')}-*`;
      const temporary = temporaryPath('b');
      const made: StorageStep = { action: 'truncate', path: temporary };
      const removed: StorageStep = { action: 'delete', path: temporary };
      const moved: StorageStep = {
        action: 'rename',
        path: objectPath('b'),
        from: temporary,
      };
      const final = { ...made, path: objectPath('b') };
      const removals = (how: Injection['how'], ...run: StorageStep[]) =>
        reachProblems(
          [slide, made, moved, final],
          run,
          { how, step: describeStep(slide), occurrence: 1 },
          gitDirectory,
        ).filter((problem) => problem.includes('took delete'));

      test('unless it is a temporary one that a refused save has made', () => {
        expect(removals('refuse', refused, made, removed)).toEqual([]);
        expect(removals('refuse', made, refused, removed)).toEqual([]);
      });

      const cases: [string, Injection['how'], StorageStep[]][] = [
        ['that it has not made', 'refuse', [refused, removed]],
        ['before it makes it', 'refuse', [refused, removed, made]],
        ['before the refusal', 'refuse', [made, removed, refused]],
        ['after a kill', 'kill', [slide, made, removed]],
        ['twice', 'refuse', [refused, made, removed, removed]],
        ['that it has moved', 'refuse', [refused, made, moved, removed]],
        [
          'that it was refused to make',
          'refuse',
          [refused, { ...made, refused: true }, removed],
        ],
        [
          'that is no temporary one',
          'refuse',
          [refused, final, { ...final, action: 'delete' }],
        ],
      ];
      for (const [what, how, run] of cases)
        test(`an object ${what}`, () =>
          expect(removals(how, ...run)).toHaveLength(1));

      test('that the control does not make', () => {
        const other = temporaryPath('c');
        expect(
          removals(
            'refuse',
            refused,
            { ...made, path: other },
            { ...removed, path: other },
          ),
        ).toHaveLength(1);
      });
    });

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
      indexBytes: null,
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
    const cleanup: StorageStep = { action: 'delete', path: streaming };
    expect(
      cut('refuse', [
        { action: 'commit', path: streaming, refused: true },
        { action: 'listing', path: streaming },
        cleanup,
      ]),
    ).toEqual({
      [second.object]: begunObjects[second.object],
    });
    expect(cut('refuse', [...steps, cleanup])).toEqual({
      [first.object]: begunObjects[first.object],
    });
    expect(cut('refuse', [...steps, { ...cleanup, refused: true }])).toEqual(
      begunObjects,
    );
    expect(cut('refuse')).toEqual(begunObjects);
  });
});

// These cases make the calls of a save themselves, and others that change the
// project in ways the wrapper has no step for.
describe('the storage steps of a process', () => {
  const file = fixturePaths.firstSlide;
  const folder = path.posix.dirname(file);
  const temporary = `${folder}/.opening.md.*.tmp`;
  const source = processSource(
    `
      import { randomUUID } from 'crypto';
      import path from 'path';
      const { writeFile: writeUnseen } = fs.promises;
      const { promises } = fs;

      async function writeTemporary(file) {
        const temporary = path.join(
          path.dirname(file),
          '.' + path.basename(file) + '.' + randomUUID() + '.tmp',
        );
        const handle = await promises.open(temporary, 'wx');
        await handle.write(Buffer.from('new'));
        await handle.sync();
        await handle.close();
        return temporary;
      }

      async function syncFolder(file) {
        const folder = await promises.open(path.dirname(file), 'r');
        await folder.sync();
        await folder.close();
      }
    `,
    `{
      async replace(file) {
        await promises.rename(await writeTemporary(file), file);
        await syncFolder(file);
      },
      async linkNew(file) {
        const temporary = await writeTemporary(file);
        await promises.link(temporary, file + '.new');
        await promises.unlink(temporary);
      },
      async writeRecord(file) {
        const name = 'rapidcmi5-owner';
        const record = path.join(path.dirname(file), '../../.git', name);
        for (const target of [record, file])
          await promises.writeFile(
            path.join(path.dirname(target), '.rc5-tmp-' + name + '-0123456789abcdef'),
            'new',
          );
      },
      append: (file) => promises.appendFile(file, 'more'),
      failToCreate: (file) => promises.writeFile(file, 'new', { flag: 'wx' }),
      copy: (file) => promises.copyFile(file, file + '.copy'),
      writeAtOnce: (file) => fs.writeFileSync(file, 'new'),
      async writeByNumber(file) {
        const handle = await promises.open(file, 'r+');
        fs.writeSync(handle.fd, 'new');
        await handle.close();
      },
      async changeMode(file) {
        const handle = await promises.open(file, 'r');
        await handle.chmod(0o755);
        await handle.close();
      },
      async changeTimes(file) {
        const handle = await promises.open(file, 'r');
        await handle.utimes(1, 1);
        await handle.close();
      },
      writeUnseen: (file) => writeUnseen(file, 'new'),
    }`,
  );

  /** Makes one of the calls above on the first slide of a new project. */
  async function run(method: string, point?: string) {
    const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-contract-'));
    try {
      const root = path.join(userData, 'project');
      fs.mkdirSync(root);
      await seedFixture(root);
      const before = readProject(root);
      const ended = await runProcess(source, userData, {
        root,
        injection: point ? parsePoint(point) : null,
        calls: [{ method, args: [path.join(root, file)] }],
      });
      const left = readProject(root);
      return {
        ...ended,
        names: ended.steps.map(describeStep),
        faults: [...ended.faults, ...unnamedChanges(before, left, ended.steps)],
        left: left.entries,
      };
    } finally {
      fs.rmSync(userData, { recursive: true, force: true });
    }
  }

  const written = [
    `truncate ${temporary}`,
    `write ${temporary}`,
    `sync ${temporary}`,
  ];

  test('name a file replaced through a temporary one, the same in every run', async () => {
    const runs = await Promise.all([run('replace'), run('replace')]);
    for (const { names, faults, failure } of runs)
      expect({ names, faults, failure }).toEqual({
        names: [...written, `rename ${temporary} to ${file}`, `sync ${folder}`],
        faults: [],
        failure: null,
      });
  });

  test('name a new file linked from a temporary one', async () => {
    const { names, faults, failure } = await run('linkNew');
    expect({ names, faults, failure }).toEqual({
      names: [
        ...written,
        `link ${temporary} to ${file}.new`,
        `delete ${temporary}`,
      ],
      faults: [],
      failure: null,
    });
  });

  for (const [step, content] of [
    [`truncate ${temporary}`, ''],
    [`write ${temporary}`, btoa('new')],
    [`sync ${temporary}`, btoa('new')],
  ]) {
    test(`a kill after ${step} leaves the temporary file`, async () => {
      const { names, signal, left, faults } = await run(
        'replace',
        `killing after ${step} #1`,
      );
      expect(names.at(-1)).toBe(step);
      expect(signal).toBe('SIGKILL');
      expect(left[temporary]).toBe(content);
      expect(faults).toEqual([]);
    });
  }

  test('a refused sync fails the write', async () => {
    const { failure, left } = await run(
      'replace',
      `refusing sync ${temporary} #1`,
    );
    expect(failure).toContain('EIO');
    expect(left[file]).toBe(Buffer.from(fixtureFiles[file]).toString('base64'));
  });

  test('an addition to a file only writes, and a call that fails is no step', async () => {
    const [added, failed] = await Promise.all([
      run('append'),
      run('failToCreate'),
    ]);
    expect(added.names).toEqual([`write ${file}`]);
    expect(added.faults).toEqual([]);
    expect(failed.names).toEqual([]);
    expect(failed.failure).toContain('EEXIST');
  });

  test('the record of who has the project open is no step, and a file of its name elsewhere is', async () => {
    const { names, failure } = await run('writeRecord');
    const other = `${folder}/.rc5-tmp-rapidcmi5-owner-*`;
    expect({ names, failure }).toEqual({
      names: [`truncate ${other}`, `write ${other}`],
      failure: null,
    });
  });

  test('a change of permissions is a step', async () => {
    const { names, faults, failure } = await run('changeMode');
    expect({ names, faults, failure }).toEqual({
      names: [`metadata ${file}`],
      faults: [],
      failure: null,
    });
  });

  for (const [method, fault] of [
    ['copy', 'fs.promises.copyFile'],
    ['writeAtOnce', 'fs.writeFileSync'],
    ['writeByNumber', 'fs.writeSync'],
    ['changeTimes', 'the handle method utimes'],
    ['writeUnseen', `${file} changed without a step`],
  ]) {
    test(`a change without a step is a fault: ${method}`, async () => {
      const { names, faults, failure } = await run(method);
      expect(names).toEqual([]);
      expect(failure).toBeNull();
      expect(faults).toContainEqual(expect.stringContaining(fault));
    });
  }
});
