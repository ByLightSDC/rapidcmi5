import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import { deflateSync } from 'node:zlib';

import { getGitDirectory } from '../services/git/gitMetadata';
import { getRepoPath, GitOperations } from '../services/git/gitOperations';
import type { ModifiedFile } from '../services/git/types';
import { GitFS } from '../services/storage/fileSystem';
import { fsType } from '../services/storage/repository';

// Git in a picked folder and in browser storage goes through the same calls.
// A refused write opens its file first and then stores nothing, as a full
// folder leaves it.

const project = { repoName: 'course', fileSystemType: fsType.localFileSystem };
const dir = getRepoPath(project);
const gitdir = getGitDirectory(dir);
const index = `${gitdir}/index`;
const slide = 'intro/slide-1.md';
const renamed = 'intro/opening.md';
const savedText = 'The text the author saved';
const author = { name: 'Author', email: 'author@example.com' };

let fs: ReturnType<typeof createFsFromVolume>;
let repo: { fs: typeof fs; dir: string; gitdir: string };
let operations: GitOperations;

const write = (file: string, text: string) =>
  fs.writeFileSync(`${dir}/${file}`, text);
const stage = async () =>
  operations.gitAddAllModified(
    project,
    await operations.gitRepoStatus(project),
  );
const readIndex = () => Buffer.from(fs.readFileSync(index)).toString('hex');

/** Runs a call and gives its error, or null when it succeeds. */
const failureOf = (run: () => Promise<unknown>) =>
  run().then(
    () => null,
    (error: unknown) => error,
  );

/** Reads a stored file, or gives the reason it cannot be read. */
const readBlob = (oid: string, filepath?: string) =>
  git.readBlob({ ...repo, oid, filepath }).then(
    ({ blob }) => Buffer.from(blob).toString('utf8'),
    (error: unknown) => error,
  );

/** Refuses the bytes of the files it is asked about until it is lifted. */
function refuseWrites(isRefused: (file: string) => boolean) {
  const { writeFile } = fs.promises;
  const spy = jest
    .spyOn(fs.promises, 'writeFile')
    .mockImplementation(async (...args: Parameters<typeof writeFile>) => {
      const file = String(args[0]);
      if (!isRefused(file)) return Reflect.apply(writeFile, fs.promises, args);
      fs.writeFileSync(file, '');
      throw Object.assign(new Error(`ENOSPC: no space left, '${file}'`), {
        code: 'ENOSPC',
      });
    });
  return () => spy.mockRestore();
}

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  fs = createFsFromVolume(new Volume());
  repo = { fs, dir, gitdir };
  const storage = new GitFS(false);
  storage.fs = fs;
  operations = new GitOperations(storage);
  await operations.initGitRepo(project);
  await storage.createFile(project, slide, 'The first text');
  await storage.createFile(project, 'RC5.yaml', 'title: Course');
  await stage();
  await operations.gitCommit(project, 'First', author.email, author.name);
});

afterEach(() => jest.restoreAllMocks());

describe('staging a file whose Git object is damaged', () => {
  const damage: [string, (whole: Buffer) => Buffer][] = [
    ['is empty', () => Buffer.alloc(0)],
    ['was cut short', (whole) => whole.subarray(0, whole.length - 8)],
    ['holds other bytes', () => deflateSync('blob 5\0other')],
  ];
  let object: string;
  let oid: string;
  let whole: Buffer;

  beforeEach(async () => {
    // The file is staged and taken back, which leaves its object behind.
    write(slide, savedText);
    await stage();
    await operations.gitUnStageFile(project, slide);
    ({ oid } = await git.hashBlob({ object: savedText }));
    object = `${gitdir}/objects/${oid.slice(0, 2)}/${oid.slice(2)}`;
    whole = Buffer.from(fs.readFileSync(object));
  });

  it('keeps an object that is whole', async () => {
    await stage();

    expect(Buffer.from(fs.readFileSync(object)).equals(whole)).toBe(true);
    expect(await readBlob(oid)).toBe(savedText);
  });

  // The author is told that the file was saved, but nobody can read it from
  // the commit.
  it.failing.each(damage)(
    'stores the file again when the object %s',
    async (_name, damaged) => {
      fs.writeFileSync(object, damaged(whole));

      await stage();

      expect(await readBlob(oid)).toBe(savedText);
    },
  );
});

describe('a commit after storage refused a Git object', () => {
  let refusal: unknown;
  let stored: unknown;

  beforeEach(async () => {
    write(slide, savedText);
    const allow = refuseWrites((file) => file.startsWith(`${gitdir}/objects/`));
    refusal = await failureOf(stage);
    allow();
    await stage();
    await operations.gitCommit(project, 'Save', author.email, author.name);
    stored = await readBlob(
      await git.resolveRef({ ...repo, ref: 'HEAD' }),
      slide,
    );
  });

  it('reported that the file was not staged', () => {
    expect(refusal).toMatchObject({ message: 'Could not stage files' });
  });

  // The refused write leaves an empty object, which the next save takes for the
  // file it already stored.
  it.failing('holds the saved file', () => {
    expect(stored).toBe(savedText);
  });
});

describe('storage that keeps refusing the index', () => {
  let before: string;
  let after: string;
  let refusal: unknown;

  beforeEach(async () => {
    before = readIndex();
    write(slide, savedText);
    const allow = refuseWrites((file) => file === index);
    refusal = await failureOf(stage);
    allow();
    after = readIndex();
  });

  it('reports that the file was not staged', () => {
    expect(refusal).toMatchObject({ message: 'Could not stage files' });
  });

  // The index is left empty, so Git no longer knows any file of the project.
  it.failing('leaves the index as it was', () => {
    expect(after).toBe(before);
  });
});

describe('staging a renamed slide', () => {
  let changes: ModifiedFile[];
  let writes: number;

  /** Counts the writes of the index, and refuses those after the first. */
  const countIndexWrites = (refuseLater: boolean) => {
    const { writeFile } = fs.promises;
    writes = 0;
    const spy = jest
      .spyOn(fs.promises, 'writeFile')
      .mockImplementation(async (...args: Parameters<typeof writeFile>) => {
        if (args[0] === index && ++writes > 1 && refuseLater) {
          throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
        }
        return Reflect.apply(writeFile, fs.promises, args);
      });
    return () => spy.mockRestore();
  };
  const stagedSlides = async () =>
    (await git.listFiles(repo)).filter((file) => file.startsWith('intro/'));

  beforeEach(async () => {
    fs.renameSync(`${dir}/${slide}`, `${dir}/${renamed}`);
    changes = await operations.gitRepoStatus(project);
  });

  it('stages the new name and takes the old one out', async () => {
    await operations.gitAddAllModified(project, changes);

    expect(await stagedSlides()).toEqual([renamed]);
  });

  // A save that stops between the two writes leaves the slide staged under
  // both names, and the next commit holds it twice.
  it.failing('stages both names or neither', async () => {
    const allow = countIndexWrites(true);
    await failureOf(() => operations.gitAddAllModified(project, changes));
    allow();

    const staged = await stagedSlides();
    expect([[slide], [renamed]]).toContainEqual(staged);
  });

  // The new name and the old one are staged by a write of the index each.
  it.failing('writes the index once', async () => {
    const restore = countIndexWrites(false);
    await operations.gitAddAllModified(project, changes);
    restore();

    expect(writes).toBe(1);
  });

  it('keeps a failed staging out of the next one', async () => {
    const before = await git.listFiles(repo);
    const { readFile } = fs.promises;
    write('other.md', 'other');
    const read = jest
      .spyOn(fs.promises, 'readFile')
      .mockImplementation(async (...args: Parameters<typeof readFile>) => {
        if (args[0] === `${dir}/${renamed}`) throw new Error('Disk busy');
        return Reflect.apply(readFile, fs.promises, args);
      });
    const all = await operations.gitRepoStatus(project);
    expect(
      await failureOf(() => operations.gitAddAllModified(project, all)),
    ).toMatchObject({ message: 'Could not stage files' });
    read.mockRestore();
    expect(await git.listFiles(repo)).toEqual(before);

    write('RC5.yaml', 'title: Changed');
    await operations.gitStageFile(project, 'RC5.yaml');

    expect(await git.listFiles(repo)).toEqual(before);
  });
});
