import { execFileSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { ElectronFsHandler } from './fileSystem';

// Windows takes both separators, and Git writes some paths with the other one
// than the app. On other systems a folder with a backslash in its name and a
// link to it stand in for that: both spellings lead to the same project.

const mockTop = fs.realpathSync(
  fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-windows-paths-')),
);
const mockUserData = `${mockTop}\\data`;

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData },
  dialog: {},
}));
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  sortProjectMetas: (metas: unknown[]) => metas,
}));
jest.mock('../cmi5Builder/build', () => ({ getAssetPath: jest.fn() }));
jest.mock('../userSettings/recentProjects', () => ({
  recentProjectsStore: { get: () => [] },
  addRecentProject: jest.fn(),
  removeRecentProject: jest.fn(),
}));

const project = '/localFileSystem/course-project';
const dir = path.join(
  mockUserData,
  'RapidCMI5',
  'localFileSystem',
  'course-project',
);
const slide = 'course/one.md';
let handler: ElectronFsHandler;

const git = (...args: string[]) =>
  execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8' }).trimEnd();
const text = () => fs.readFileSync(path.join(dir, slide), 'utf8');

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fs.mkdirSync(mockUserData, { recursive: true });
  if (process.platform !== 'win32') {
    fs.symlinkSync(mockUserData, `${mockTop}/data`);
    const { normalize, relative } = path;
    const asOnWindows = (file: string) =>
      file.replace(`${mockTop}/data`, () => mockUserData);
    jest
      .spyOn(path, 'normalize')
      .mockImplementation((file) => asOnWindows(normalize(file)));
    jest
      .spyOn(path, 'relative')
      .mockImplementation((from, to) =>
        relative(asOnWindows(from), asOnWindows(to)),
      );
  }
  handler = new ElectronFsHandler(false);
  await handler.makeProjectsFolder();
  await handler.gitInitRepo(project, 'work');
  await handler.setGitConfig(project, 'user.name', 'Author');
  await handler.setGitConfig(project, 'user.email', 'author@example.com');
  for (const saved of ['First', 'Saved']) {
    await handler.writeFile(`${project}/${slide}`, saved);
    await handler.gitStage(project, [slide], []);
    if (saved === 'First')
      await handler.gitCommit(project, 'First', 'Author', 'a@example.com');
  }
});

afterEach(() => {
  jest.restoreAllMocks();
  fs.rmSync(`${mockTop}/data`, { force: true, recursive: true });
  fs.rmSync(mockUserData, { force: true, recursive: true });
});

afterAll(() => fs.rmSync(mockTop, { recursive: true, force: true }));

const actions: [string, () => Promise<unknown>, string, string][] = [
  [
    'unstages',
    () => handler.gitResetIndex(project, slide),
    'Saved',
    ` M ${slide}`,
  ],
  ['reverts', () => handler.revertFileToHEAD(project, slide), 'First', ''],
];
for (const [name, act, after, status] of actions) {
  test(`${name} a file`, async () => {
    await act();

    expect(git('status', '--porcelain')).toBe(status);
    expect(text()).toBe(after);
  });

  test(`${name} nothing when the note of the staged files cannot be written`, async () => {
    const { open } = fs.promises;
    jest.spyOn(fs.promises, 'open').mockImplementation(async (...args) => {
      if (!String(args[0]).includes('rapid-staged')) return open(...args);
      throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
    });

    await expect(act()).rejects.toThrow('EIO');

    expect(git('status', '--porcelain')).toBe(`M  ${slide}`);
    expect(text()).toBe('Saved');
  });
}
