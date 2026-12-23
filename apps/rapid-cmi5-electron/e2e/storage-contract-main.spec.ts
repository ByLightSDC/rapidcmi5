import {
  _electron as electron,
  ElectronApplication,
  expect,
  Locator,
  Page,
  test,
} from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';
import {
  completedSaveProblems,
  ContractRun,
  fixtureAuthor,
  fixtureBranch,
  fixtureFiles,
  fixturePaths,
  Injection,
  Marks,
  Outcome,
  outcomeNames,
  outcomes,
  parsePoint,
  ProjectFiles,
  reachProblems,
  requiredInjections,
  pointName,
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
import git from 'isomorphic-git';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { desktopMatrix } from '../src/app/api/fileSystem/fileSystem.contract.marks';

// The desktop app's save at a few of the points that the handler's own
// contract test interrupts in a Node process, here in the real Electron
// main process with the real window. The main process's file calls are
// named as that test names them, one is refused, or the main process is
// killed with SIGKILL right after one. The app is then started twice more
// on the same folder, the project is opened in the window, and the folder
// is read cold from the disk each time. Each point has to show the losses
// the Node test marks for it, and no others, so that the Node test speaks
// for the app. What the window shows on opening and after the save is
// checked here alone. The window is served by the editor's dev server, and
// each run keeps its settings and projects in a new temporary profile that
// the app is started on, so the app never touches the user's own projects,
// and nothing is written to a path that leads outside that profile. It
// runs with this app's Playwright config, on the built main process and the
// editor that RENDERER_URL names, by default the dev server on port 4200.

const gitDirectory = '.git';
const project = 'contract-project';
const mainScript = path.join(
  workspaceRoot,
  'dist/apps/rapid-cmi5-electron/main.js',
);
const rendererURL = process.env.RENDERER_URL ?? 'http://localhost:4200';

/**
 * The points run here, with what the window shows for each beyond the Node
 * test's marks. Their other outcomes take the Node test's marks.
 */
const manifestEmptied =
  'The course does not open, because its manifest reopens empty.';
const statusUnread =
  'The editor warns that it cannot read the Git status, because the index reopens empty.';

const points: Partial<Record<ScenarioId, Record<string, Marks>>> = {
  'slide-edit': {
    'refusing write contract/RC5.yaml #1': {
      opens: { 'the editor showed no course': manifestEmptied },
    },
    'killing after truncate contract/intro/opening.md #1': {},
    'killing after write contract/intro/opening.md #1': {},
    'killing after write .git/objects/1d/86fba4bcc292f60de21df4bd90148fa137def5 #1':
      {},
    'killing after truncate .git/index #1': {
      opens: {
        'the editor showed the dialog "Git Status Not Available"': statusUnread,
      },
    },
  },
  commit: {
    'killing after truncate .git/refs/heads/main #1': {},
  },
};

/** The outcomes only the app can show. */
const windowOutcomes: Outcome[] = ['opens', 'receipt'];

/**
 * Names each change the main process makes to the project's folder as the
 * handler's contract test does, and refuses one or kills the process right
 * after one. Every step taken is written to the report file at once, so the
 * report survives the kill. It runs in the main process.
 */
async function instrumentMain(
  _electron: unknown,
  {
    root,
    injection,
    report,
    time,
  }: {
    root: string;
    injection: Injection | null;
    report: string;
    time: string;
  },
) {
  const fs = process.getBuiltinModule('fs');
  const path = process.getBuiltinModule('path');
  // Commits record the time, and the contract compares them across runs.
  Date.now = () => Date.parse(time);
  const steps: StorageStep[] = [];
  const save = () => fs.writeFileSync(report, JSON.stringify(steps));
  save();
  const inside = (target: unknown): target is string =>
    typeof target === 'string' &&
    !path.relative(root, path.resolve(target)).startsWith('..');
  const relative = (target: string) =>
    path.relative(root, path.resolve(target)).split(path.sep).join('/');
  const named = ({ action, path, from }: StorageStep) =>
    action === 'rename' ? `rename ${from} to ${path}` : `${action} ${path}`;
  const step = async <T>(
    action: StorageStep['action'],
    target: string,
    run: () => Promise<T>,
    from?: string,
  ) => {
    const taken: StorageStep = { action, path: relative(target) };
    if (from) taken.from = relative(from);
    const name = named(taken);
    const occurrence =
      steps.filter((earlier) => named(earlier) === name).length + 1;
    const hit = (how: Injection['how']) =>
      injection?.how === how &&
      injection.step === name &&
      injection.occurrence === occurrence;
    if (hit('refuse')) {
      steps.push({ ...taken, refused: true });
      save();
      throw Object.assign(new Error(`EIO: i/o error, ${action} '${target}'`), {
        code: 'EIO',
      });
    }
    const result = await run();
    steps.push(taken);
    save();
    if (hit('kill')) process.kill(process.pid, 'SIGKILL');
    return result;
  };
  const promises = fs.promises;
  const original = { ...promises };
  const replace = (name: keyof typeof promises, value: unknown) =>
    Object.defineProperty(promises, name, { value, configurable: true });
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
      return step('write', file, () => original.writeFile(file, data, options));
    },
  );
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
      return step('listing', missing, () => original.mkdir(folder, options));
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
}

/**
 * Where a path leads once its relative parts and links are resolved. Its last
 * parts may not exist yet. A link that leads nowhere fails, because a write
 * would follow it.
 */
function resolvePlace(target: string): string {
  const full = path.resolve(target);
  return fs.lstatSync(full, { throwIfNoEntry: false })
    ? fs.realpathSync(full)
    : path.join(resolvePlace(path.dirname(full)), path.basename(full));
}

/** Where a path leads, which has to be inside the profile, or this refuses it. */
function placeInProfile(profile: string, target: string) {
  const place = resolvePlace(target);
  const inside = path.relative(resolvePlace(profile), place);
  if (
    !inside ||
    inside === '..' ||
    inside.startsWith(`..${path.sep}`) ||
    path.isAbsolute(inside)
  )
    throw new Error(`${target} leads to ${place}, outside the test profile.`);
  return place;
}

/** The fixture course committed once by Git in the project folder, all of it inside the profile. */
async function seedFixture(profile: string, project: string) {
  const root = placeInProfile(profile, project);
  const repo = { fs, dir: root };
  fs.mkdirSync(root, { recursive: true });
  placeInProfile(profile, path.join(root, gitDirectory));
  await git.init({ ...repo, defaultBranch: fixtureBranch });
  for (const [file, bytes] of Object.entries(fixtureFiles)) {
    const place = placeInProfile(profile, path.join(root, file));
    fs.mkdirSync(path.dirname(place), { recursive: true });
    fs.writeFileSync(place, bytes);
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

/** Reads every folder and file under the project root from the disk. */
function readProject(root: string) {
  const files: ProjectFiles = {};
  for (const entry of fs.readdirSync(root, {
    recursive: true,
    withFileTypes: true,
  })) {
    const full = path.join(entry.parentPath, entry.name);
    files[path.relative(root, full).split(path.sep).join('/')] =
      entry.isDirectory() ? null : new Uint8Array(fs.readFileSync(full));
  }
  return snapshotProject(files, gitDirectory, inflate);
}

/** A new empty folder for the app's settings and projects, made before the app starts. */
function createProfile() {
  return fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-contract-app-')),
  );
}

/** Where the app keeps the project in a profile. */
const projectRoot = (profile: string) =>
  path.join(profile, 'RapidCMI5', 'localFileSystem', project);

/**
 * Starts the app on the profile, with its window on the editor. The profile
 * is named by a switch, which holds on every system, and the app has to
 * report it as its own before anything else is asked of it. The app runs as
 * an author runs it, because in its test mode it empties its project folder
 * whenever it starts, which would leave nothing to reopen.
 */
async function launch(profile: string) {
  const app = await electron.launch({
    args: [mainScript, `--user-data-dir=${profile}`],
    cwd: workspaceRoot,
  });
  const userData = await app.evaluate(({ app }) => app.getPath('userData'));
  if (resolvePlace(userData) !== resolvePlace(profile)) {
    await app.close();
    throw new Error(
      `The app keeps its data in ${userData}, not in ${profile}.`,
    );
  }
  const window = await app.firstWindow();
  window.setDefaultTimeout(30_000);
  // The manifest records the time of the save, and the contract compares it
  // across runs.
  await window.clock.setFixedTime(saveTime);
  await app.evaluate(
    ({ BrowserWindow }, url) => BrowserWindow.getAllWindows()[0].loadURL(url),
    rendererURL,
  );
  return { app, window };
}

/**
 * Opens the project through the window's Open Existing Project button, with
 * the folder picker answered in the main process.
 */
async function openProject(
  app: ElectronApplication,
  window: Page,
  root: string,
) {
  await app.evaluate(({ dialog }, folder) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [folder],
    });
  }, root);
  await window.getByTestId('open-repo-button').first().click();
  return settleOpening(
    window,
    window.getByRole('button', {
      name: 'Save Files',
      exact: true,
      includeHidden: true,
    }),
  );
}

/**
 * Waits until the opening ends and returns null, or what the author saw
 * instead of a clean opening. The editor shows the designer last, after any
 * dialog about the project, so the opening ends with the designer, with or
 * without a course, or with an error. A success message is not an answer,
 * because the editor shows one whether or not the course loads. An editor
 * that does not end the opening in time fails the run in the harness,
 * outside any mark.
 */
async function settleOpening(page: Page, ready: Locator) {
  const noCourse = page.getByText('Please create a course to get started.');
  const dialog = page.getByRole('dialog').getByRole('heading');
  const failed = page
    .getByRole('alert')
    .filter({ hasNotText: /successfully/ })
    .or(page.getByText(/^Failed to /));
  await expect(ready.or(noCourse).or(failed).first()).toBeVisible({
    timeout: 30_000,
  });
  const seen: string[] = [];
  if (await dialog.count())
    seen.push(`the dialog "${await dialog.first().innerText()}"`);
  if (await noCourse.isVisible()) seen.push('no course');
  if (await failed.count())
    seen.push(`the error "${await failed.first().innerText()}"`);
  return seen.length ? `the editor showed ${seen.join(' and ')}` : null;
}

/** Edits the open slide and saves it through the Save Files dialog. */
async function save(window: Page, scenario: Scenario) {
  await expect(
    window.getByRole('treeitem', { name: /^Opening / }),
  ).toBeVisible();
  await window
    .getByRole('button', { name: 'Edit Markdown', exact: true })
    .click();
  await window
    .locator('.cm-content')
    .first()
    .fill(new TextDecoder().decode(scenario.written[fixturePaths.firstSlide]));
  await window.getByRole('button', { name: 'Save Files', exact: true }).click();
  // The dialog hands its fields to the save 100 ms after a change, so the
  // window's clock stops while the box is set and then moves past that pause.
  // It starts a minute ahead, so that it is never in the past, and the time
  // the window reads stays fixed.
  await window.clock.pauseAt(Date.parse(saveTime) + 60_000);
  await window
    .getByRole('dialog')
    .getByRole('checkbox')
    .setChecked(scenario.commits);
  await window.clock.runFor(400);
  await window.clock.resume();
  await window
    .getByRole('dialog')
    .getByRole('button', { name: 'Save', exact: true })
    .click();
}

/** What the window told the author once the save settled. */
async function receipt(window: Page): Promise<SaveReceipt> {
  const saved = window.getByText(/^Files Saved/);
  const failed = window
    .getByRole('dialog')
    .getByRole('alert')
    .filter({ hasNotText: 'Do not reload the page' });
  await expect(saved.or(failed).first()).toBeVisible();
  return (await saved.isVisible())
    ? { state: 'saved', message: await saved.innerText() }
    : { state: 'failed', message: await failed.innerText() };
}

interface AppRun extends ContractRun {
  signal: string | null;
}

async function runScenario(
  scenario: Scenario,
  injection: Injection | null,
): Promise<AppRun> {
  const profile = createProfile();
  const report = path.join(profile, 'steps.json');
  try {
    const root = projectRoot(profile);
    // The project is written before the app starts, as an author's project is
    // on the disk before, because one written while the app starts does not
    // open.
    await seedFixture(profile, root);
    const { app, window } = await launch(profile);
    const exited = new Promise<string | null>((resolve) =>
      app.process().once('exit', (_code, signal) => resolve(signal)),
    );
    expect(
      await openProject(app, window, root),
      'the fixture opens',
    ).toBeNull();
    // Opening the project adds folders of its own, so the project is read
    // once it is open, as the author's save finds it.
    const before = readProject(root);
    await app.evaluate(instrumentMain, {
      root,
      injection,
      report,
      time: saveTime,
    });
    await save(window, scenario);
    let saved: SaveReceipt | null = null;
    if (injection?.how === 'kill') {
      await exited;
    } else {
      saved = await receipt(window);
      await app.close();
    }
    const signal = await exited;
    const steps: StorageStep[] = JSON.parse(fs.readFileSync(report, 'utf8'));
    const openings: (string | null)[] = [];
    const reopened = [];
    for (let i = 0; i < 2; i++) {
      const again = await launch(profile);
      openings.push(await openProject(again.app, again.window, root));
      await again.app.close();
      reopened.push(readProject(root));
    }
    return { before, receipt: saved, openings, reopened, steps, signal };
  } catch (error) {
    const point = injection ? pointName(injection) : 'the control';
    throw new Error(`The run ${point} failed in the harness: ${error}`);
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
  }
}

test('the fixture is refused at any place outside the profile', async () => {
  const profile = createProfile();
  const outside = createProfile();
  try {
    fs.symlinkSync(outside, path.join(profile, 'linked'), 'junction');
    fs.symlinkSync(
      path.join(outside, 'missing'),
      path.join(profile, 'dangling'),
      'junction',
    );
    for (const place of [
      path.join(profile, '..', path.basename(outside), project),
      path.join(profile, 'linked', project),
      path.join(profile, 'dangling', project),
      `${profile}-beside`,
      profile,
    ])
      await expect(seedFixture(profile, place), place).rejects.toThrow();
    // A folder already in the project can lead outside as well.
    const root = projectRoot(profile);
    fs.mkdirSync(root, { recursive: true });
    fs.symlinkSync(outside, path.join(root, 'contract'), 'junction');
    await expect(seedFixture(profile, root)).rejects.toThrow(/outside/);
    expect(fs.readdirSync(outside)).toEqual([]);
    fs.rmSync(path.join(root, 'contract'));
    await seedFixture(profile, root);
    expect(fs.existsSync(path.join(root, fixturePaths.manifest))).toBe(true);
  } finally {
    fs.rmSync(profile, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  }
});

for (const scenario of Object.values(scenarios)) {
  const appPoints = points[scenario.id];
  if (!appPoints) continue;
  const nodePoints = desktopMatrix[scenario.id];
  test.describe(`desktop app, ${scenario.title}`, () => {
    // The cases share one setup, so they run in order in one worker.
    test.describe.configure({ mode: 'default' });
    let control: AppRun;
    let revisions: Revisions;
    const runs = new Map<string, AppRun | Error>();

    test.beforeAll(async () => {
      test.setTimeout((Object.keys(appPoints).length + 1) * 120_000);
      control = await runScenario(scenario, null);
      revisions = { before: control.before, after: control.reopened[0] };
      for (const name of Object.keys(appPoints)) {
        runs.set(
          name,
          await runScenario(scenario, parsePoint(name)).catch(
            (error: Error) => error,
          ),
        );
      }
    });

    const runOf = (name: string) => {
      const run = runs.get(name);
      if (!run) throw new Error('The run of this injection is missing.');
      if (run instanceof Error) throw run;
      return run;
    };
    const found = (name: string, outcome: Outcome) =>
      outcomes[outcome].problems(
        scenario,
        runOf(name),
        revisions,
        gitDirectory,
      );

    test('a completed save reopens the saved revision twice and says saved', () => {
      expect(control.receipt?.state).toBe('saved');
      expect(control.openings).toEqual([null, null]);
      expect(completedSaveProblems(scenario, revisions, gitDirectory)).toEqual(
        [],
      );
      expect(stableReopenProblems(control.reopened)).toEqual([]);
    });

    test("the window's save takes the steps the Node test makes for it", () => {
      expect(requiredInjections(control.steps).map(pointName).sort()).toEqual(
        Object.keys(nodePoints).sort(),
      );
    });

    for (const [name, windowMarks] of Object.entries(appPoints)) {
      const injection = parsePoint(name);
      const marks: Marks = { ...nodePoints[name] };
      for (const outcome of windowOutcomes) delete marks[outcome];
      Object.assign(marks, windowMarks);
      test(`${name}: the injection hits that step`, () => {
        const run = runOf(name);
        expect(
          reachProblems(control.steps, run.steps, injection, gitDirectory),
        ).toEqual([]);
        expect(run.signal).toBe(injection.how === 'kill' ? 'SIGKILL' : null);
      });
      for (const outcome of outcomeNames) {
        if (outcome === 'receipt' && injection.how === 'kill') continue;
        const { title } = outcomes[outcome];
        const marked = marks[outcome] ?? {};
        test(`${name}: ${title}`, () => {
          expect(
            found(name, outcome).filter(({ subject }) => !marked[subject]),
          ).toEqual([]);
        });
        for (const [subject, loss] of Object.entries(marked)) {
          test(`${name}: ${title}, ${subject}`, () => {
            // A run that failed in the harness fails here, before the mark.
            const problems = found(name, outcome);
            test.fail(true, loss);
            expect(
              problems.filter((problem) => problem.subject === subject),
            ).toEqual([]);
          });
        }
      }
    }
  });
}
