import fs from 'fs';
import os from 'os';
import path from 'path';
import { createProjectsFolder } from './projectsFolder';

let place: string;
let folder: string;
const read = () => fs.readFileSync(path.join(folder, 'AGENTS.md'), 'utf8');

beforeEach(() => {
  place = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-folder-'));
  folder = path.join(place, 'projects');
});
afterEach(() => fs.rmSync(place, { recursive: true }));

test('the folder and the notes are made when they are missing', async () => {
  await createProjectsFolder(folder, 'Notes')();

  expect(fs.readdirSync(folder)).toEqual(['AGENTS.md']);
  expect(read()).toBe('Notes');
});

const ownNotes = [
  ['as they are', 'My own notes'],
  ['empty', ''],
];
for (const [how, own] of ownNotes)
  test(`the notes of the author stay ${how}`, async () => {
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'AGENTS.md'), own);

    await createProjectsFolder(folder, 'Notes')();

    expect(read()).toBe(own);
  });

test('a failure does not hold Codex up, and the next start tries again', async () => {
  fs.writeFileSync(folder, 'A file is in the way');
  const prepared = createProjectsFolder(folder, 'Notes');

  await prepared();

  fs.rmSync(folder);
  await prepared();
  expect(read()).toBe('Notes');
});

test('a disk that does not answer holds Codex up for a limited time', async () => {
  const { mkdir } = fs.promises;
  fs.promises.mkdir = () => new Promise<undefined>(() => undefined);
  try {
    await createProjectsFolder(folder, 'Notes', 20)();
  } finally {
    fs.promises.mkdir = mkdir;
  }

  expect(fs.existsSync(folder)).toBe(false);
});
