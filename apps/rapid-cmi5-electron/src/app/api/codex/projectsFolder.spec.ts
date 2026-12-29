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

test('notes that an earlier version wrote are replaced while they are unchanged', async () => {
  const file = path.join(folder, 'AGENTS.md');
  fs.mkdirSync(folder);
  const earlier = fs.readFileSync(
    path.join(__dirname, 'fixtures', 'earlier-notes.txt'),
    'utf8',
  );

  fs.writeFileSync(file, `${earlier}\nMy own line`);
  await createProjectsFolder(folder, 'Notes')();
  expect(read()).toBe(`${earlier}\nMy own line`);

  fs.writeFileSync(file, earlier);
  await createProjectsFolder(folder, 'Notes')();
  expect(read()).toBe('Notes');
});

test('a folder that cannot be made fails the start, and the next one tries again', async () => {
  fs.writeFileSync(folder, 'A file is in the way');
  const prepare = createProjectsFolder(folder, 'Notes');

  await expect(prepare()).rejects.toThrow(folder);

  fs.rmSync(folder);
  await prepare();
  expect(read()).toBe('Notes');
});

test('notes that the disk does not take hold Codex up for a limited time', async () => {
  const { writeFile } = fs.promises;
  fs.promises.writeFile = () => new Promise<void>(() => undefined);
  try {
    await createProjectsFolder(folder, 'Notes', 20)();
  } finally {
    fs.promises.writeFile = writeFile;
  }

  expect(fs.readdirSync(folder)).toEqual([]);
});
