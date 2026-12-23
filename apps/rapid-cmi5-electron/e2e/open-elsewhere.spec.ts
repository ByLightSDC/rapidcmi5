import { expect, type ElectronApplication } from '@playwright/test';
import git from 'isomorphic-git';
import fs from 'node:fs';
import path from 'node:path';
import { projectId, save, test, type Profile } from './app-profile';

// The record that says which RapidCMI5 has a project open, in the real app.

const folder = ({ projects }: Profile) => path.join(projects, projectId);
const recordFile = (profile: Profile) =>
  path.join(folder(profile), '.git', 'rapidcmi5-owner');
const read = (profile: Profile) => fs.readFileSync(recordFile(profile), 'utf8');

test.beforeEach(async ({ profile }) => {
  const dir = folder(profile);
  await git.init({ fs, dir, defaultBranch: 'main' });
  fs.writeFileSync(path.join(dir, 'a.md'), 'first');
  await git.add({ fs, dir, filepath: 'a.md' });
  await git.commit({
    fs,
    dir,
    message: 'First',
    author: { name: 'Author', email: 'author@example.com' },
  });
  const recentProjects = [
    { id: projectId, lastAccessed: '2026-01-01T00:00:00.000Z' },
  ];
  fs.writeFileSync(
    path.join(profile.folder, 'config.json'),
    JSON.stringify({ recentProjects }),
  );
});

/** Answers the question of the main process, and keeps what it asked. */
const answer = (app: ElectronApplication, response: number) =>
  app.evaluate(({ dialog }, response) => {
    const asked: unknown[] = [];
    Reflect.set(globalThis, 'asked', asked);
    dialog.showMessageBox = async (...args: unknown[]) => {
      asked.push(args.at(-1));
      return { response, checkboxChecked: false };
    };
  }, response);
const asked = (app: ElectronApplication) =>
  app.evaluate(() => Reflect.get(globalThis, 'asked'));

/** The project in the list of recent projects. */
const recent = async (app: ElectronApplication) =>
  (await app.firstWindow())
    .getByTestId('recent-projects-card')
    .getByText(projectId, { exact: true });

test('a project that is open in another RapidCMI5 opens only when the author goes on', async ({
  profile,
}) => {
  const other = JSON.stringify({
    version: 1,
    host: 'desktop',
    installation: 'another',
    instance: 'another',
    lastSeen: new Date().toISOString(),
  });
  fs.writeFileSync(recordFile(profile), other);
  const app = await profile.launch();
  const entry = await recent(app);

  await answer(app, 0);
  await entry.click();
  await expect.poll(() => asked(app)).toHaveLength(1);
  expect((await asked(app))[0]).toMatchObject({
    message: 'This folder is open in another RapidCMI5',
    buttons: ['Cancel', 'Open anyway'],
  });
  await expect(entry).toBeVisible();
  expect(read(profile)).toBe(other);

  await answer(app, 1);
  await entry.click();
  await expect(entry).toBeHidden();
  expect(JSON.parse(read(profile)).installation).not.toBe('another');

  await app.close();
  expect(fs.existsSync(recordFile(profile))).toBe(false);
});

test('a project that was open when the app was killed opens without a question', async ({
  profile,
}) => {
  const killed = await profile.launch();
  await (await recent(killed)).click();
  const { dir, base } = path.parse(recordFile(profile));
  await expect.poll(() => fs.readdirSync(dir)).toContain(base);
  const exited = new Promise((resolve) =>
    killed.process().once('exit', resolve),
  );
  killed.process().kill('SIGKILL');
  await exited;
  const before = JSON.parse(read(profile));

  const app = await profile.launch();
  await answer(app, 0);
  const entry = await recent(app);
  await entry.click();
  await expect(entry).toBeHidden();

  expect(await asked(app)).toEqual([]);
  const after = JSON.parse(read(profile));
  expect(after.installation).toBe(before.installation);
  expect(after.instance).not.toBe(before.instance);
  expect(await save(app, 'after a crash')).toBeNull();
  expect(fs.readdirSync(folder(profile)).sort()).toEqual(['.git', 'a.md']);
});

test('a chosen project that the author leaves to another RapidCMI5 is not listed', async ({
  profile,
}) => {
  const settings = path.join(profile.folder, 'config.json');
  const listed = [{ id: 'other', lastAccessed: '2026-01-01T00:00:00.000Z' }];
  fs.writeFileSync(settings, JSON.stringify({ recentProjects: listed }));
  fs.writeFileSync(
    recordFile(profile),
    JSON.stringify({
      version: 1,
      host: 'desktop',
      installation: 'another',
      instance: 'another',
      lastSeen: new Date().toISOString(),
    }),
  );
  const app = await profile.launch();
  await answer(app, 0);
  await app.evaluate(({ dialog }, chosen) => {
    dialog.showOpenDialog = async () => ({
      canceled: false,
      filePaths: [chosen],
    });
  }, folder(profile));
  const readListed = () =>
    JSON.parse(fs.readFileSync(settings, 'utf8')).recentProjects;
  const open = (await app.firstWindow()).getByTestId('open-repo-button');

  await open.click();
  await expect.poll(() => asked(app)).toHaveLength(1);
  await expect(open).toBeEnabled();
  expect(readListed()).toEqual(listed);

  await answer(app, 1);
  await open.click();
  await expect
    .poll(() => readListed().map(({ id }: { id: string }) => id))
    .toEqual([projectId, 'other']);
});

test('a project made in the app has a record until the author goes back to the list', async ({
  profile,
}) => {
  const app = await profile.launch();
  const window = await app.firstWindow();
  const record = path.join(profile.projects, 'made', '.git', 'rapidcmi5-owner');

  await window.getByTestId('create-repo-button').click();
  await window.getByText('Git Credentials').click();
  for (const [field, text] of [
    ['repoDirName', 'made'],
    ['repoBranch', 'main'],
    ['authorName', 'Author'],
    ['authorEmail', 'author@example.com'],
  ])
    await window.getByTestId(`field-${field}`).fill(text);
  await window.getByTestId('submit-button').click();
  await expect.poll(() => fs.existsSync(record)).toBe(true);

  await window.getByTestId('repo-selection-button').click();
  await expect.poll(() => fs.existsSync(record)).toBe(false);
  await expect(
    window.getByTestId('recent-projects-card').getByText('made'),
  ).toBeVisible();
});
