import { firstEditor, rendererURL } from './first-editor';
import {
  _electron as electron,
  ElectronApplication,
  expect as playwrightExpect,
  Page,
  test,
} from '@playwright/test';
import { workspaceRoot } from '@nx/devkit';
import {
  completedSaveProblems,
  ContractRun,
  dialogFailure,
  fixtureAuthor,
  fixtureBranch,
  fixtureFiles,
  fixturePaths,
  hungAfter,
  Injection,
  Marks,
  Outcome,
  outcomeNames,
  outcomes,
  parsePoint,
  reachProblems,
  requiredInjections,
  pointName,
  Revisions,
  saveTime,
  SaveReceipt,
  Scenario,
  ScenarioId,
  scenarios,
  settleOpening,
  stableReopenProblems,
  unmarkedProblems,
} from '@rapid-cmi5/storage-contract';
import git from 'isomorphic-git';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openFolderButton } from './app-profile';
import { desktopMatrix } from '../src/app/api/fileSystem/fileSystem.contract.marks';
import {
  allowKeptLocks,
  changedLocks,
  gitDirectory,
  nameStorageSteps,
  ownerRecord,
  readProject,
  readStepLog,
  StepLog,
  uniquePart,
  unnamedChanges,
} from '../src/app/api/fileSystem/fileSystem.contract.steps';

// The desktop app's save at a few of the points that the handler's own
// contract test interrupts in a Node process, here in the real Electron
// main process with the real window. The main process's file calls are
// named by the wrapper that test uses, one is refused, or the main process is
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

const expect = playwrightExpect.configure({ timeout: hungAfter });

const project = 'contract-project';
const mainScript = path.join(
  workspaceRoot,
  'dist/apps/rapid-cmi5-electron/main.js',
);

/**
 * The points run here, with what the window shows for each beyond the Node
 * test's marks. Their other outcomes take the Node test's marks.
 */
const slide = 'contract/intro/.rc5-tmp-opening.md-*';
const object = '86fba4bcc292f60de21df4bd90148fa137def5';
const points: Partial<Record<ScenarioId, Record<string, Marks>>> = {
  'slide-edit': {
    'refusing write contract/.rc5-tmp-RC5.yaml-* #1': {},
    [`killing after truncate ${slide} #1`]: {},
    [`killing after rename ${slide} to contract/intro/opening.md #1`]: {},
    // The files are saved and the window says that they are not staged.
    [`refusing write .git/objects/1d/.rc5-tmp-${object}-* #1`]: {},
    [`killing after write .git/objects/1d/.rc5-tmp-${object}-* #1`]: {},
    'killing after write .git/index.lock #1': {},
  },
  commit: {
    'killing after write .git/refs/heads/main.lock #1': {},
  },
};

/** The outcomes only the app can show. */
const windowOutcomes: Outcome[] = ['opens', 'receipt'];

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
  const window = await firstEditor(app);
  window.setDefaultTimeout(hungAfter);
  // The manifest records the time of the save, and the contract compares it
  // across runs.
  await window.clock.setFixedTime(saveTime);
  // The app loads its window itself when it starts, and that page can still move
  // to another route while this one loads. Playwright follows the page it asks
  // for, where Electron's loadURL settles on whichever load ends next.
  await window.goto(rendererURL);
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
  await openFolderButton(window).click();
  return settleOpening(window, expect);
}

/** Edits the open slide and saves it before any requested commit. */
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
  if (!scenario.commits) return;
  const saved = window
    .getByTestId('save-line')
    .filter({ hasText: /^\s*Saved /, hasNotText: 'step left' });
  await expect(saved.or(window.getByRole('dialog')).first()).toBeVisible();
  if (!(await saved.isVisible())) return;
  await window.getByRole('button', { name: /^Changes/ }).click();
  const form = window.getByRole('form', { name: 'Commit changes' });
  await form
    .getByRole('textbox', { name: 'Commit message' })
    .fill('Save the slide');
  await form.getByRole('button', { name: 'Commit', exact: true }).click();
}

/** What the window told the author once the save settled. */
async function receipt(window: Page, scenario: Scenario): Promise<SaveReceipt> {
  const saved = window.getByText(
    scenario.commits ? 'Changes committed.' : 'Saved',
    { exact: true },
  );
  const failed = window
    .getByRole('dialog')
    .or(window.getByRole('form', { name: 'Commit changes' }))
    .getByRole('alert')
    .filter({ hasNotText: 'Do not reload the page' });
  await expect(saved.or(failed).first()).toBeVisible();
  return (await saved.isVisible())
    ? { state: 'saved', message: await saved.innerText() }
    : dialogFailure(await failed.innerText());
}

/**
 * Closes the app after a save. A refused one leaves text that is not saved, so
 * the app asks first, and the author chooses Close without saving.
 */
async function closeWithoutSaving(app: ElectronApplication) {
  // Electron answers this dialog itself. Playwright would otherwise answer it
  // again after the native question has closed.
  app.context().on('dialog', (dialog) => {
    expect(dialog.type()).toBe('beforeunload');
  });
  await app.evaluate(({ dialog }) => {
    dialog.showMessageBoxSync = () => 1;
  });
  await app.close();
}

interface AppRun extends ContractRun {
  faults: StepLog['faults'];
  signal: string | null;
}

async function runScenario(
  scenario: Scenario,
  injection: Injection | null,
): Promise<AppRun> {
  const profile = createProfile();
  const log = path.join(profile, 'steps.json');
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
    await app.evaluate(nameStorageSteps, {
      root,
      injection,
      log,
      time: saveTime,
      unique: uniquePart,
      ignored: ownerRecord,
    });
    try {
      await save(window, scenario);
    } catch (error) {
      if (injection?.how !== 'kill' || !window.isClosed()) throw error;
    }
    let saved: SaveReceipt | null = null;
    if (injection?.how === 'kill') {
      await exited;
    } else {
      saved = await receipt(window, scenario);
      await closeWithoutSaving(app);
    }
    const signal = await exited;
    const { steps, faults } = readStepLog(log);
    const left = readProject(root);
    faults.push(...unnamedChanges(before, left, steps));
    const openings: (string | null)[] = [];
    const reopened = [];
    for (let i = 0; i < 2; i++) {
      const again = await launch(profile);
      openings.push(await openProject(again.app, again.window, root));
      await again.app.close();
      reopened.push(readProject(root));
    }
    faults.push(...changedLocks(left, reopened));
    return {
      before,
      receipt: saved,
      openings,
      reopened,
      steps,
      faults,
      signal,
    };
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
      test.setTimeout((Object.keys(appPoints).length + 1) * 240_000);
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
    const found = (name: string, outcome: Outcome) => {
      const run = runOf(name);
      const killed = parsePoint(name).how === 'kill';
      return outcomes[outcome].problems(
        scenario,
        run,
        outcome === 'untouched' && killed
          ? allowKeptLocks(run, revisions)
          : revisions,
        gitDirectory,
      );
    };

    test('a completed save reopens the saved revision twice and says saved', () => {
      expect(control.faults).toEqual([]);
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
        expect(run.faults).toEqual([]);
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
          expect(unmarkedProblems(found(name, outcome), marked)).toEqual([]);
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
