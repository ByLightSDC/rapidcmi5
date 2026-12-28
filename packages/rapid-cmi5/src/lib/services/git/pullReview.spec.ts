import { execFileSync } from 'node:child_process';
import { compileFunction } from 'node:vm';
import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import * as YAML from 'yaml';
import { applyFailure } from './pullMessages';
import type { Decision, ReviewProject } from './pullReview';

// The editor test setup substitutes the Markdown parser, and the check of a
// merge needs the real one. The bundler runs in a process of its own.
const bundle = execFileSync(
  process.execPath,
  [
    '-e',
    `process.stdout.write(require('esbuild').buildSync({
      entryPoints: ['pullReview.ts'],
      platform: 'node',
      bundle: true,
      format: 'cjs',
      write: false,
    }).outputFiles[0].text)`,
  ],
  { cwd: __dirname, encoding: 'utf8', maxBuffer: 2 ** 26 },
);
const rules: { exports?: typeof import('./pullReview') } = {};
compileFunction(bundle, ['module', 'require'])(rules, require);
if (!rules.exports) throw new Error('The bundle has no exports.');
const {
  applyReview,
  endReview,
  hasOpenReview,
  pullIncoming,
  putBack,
  readPullReview,
  startReview,
} = rules.exports;

type Files = Record<string, string | Uint8Array>;

const dir = '/project';
const gitdir = `${dir}/.git`;
const note = `${gitdir}/rapid-review.json`;
const author = { name: 'Author', email: 'author@example.com' };
const picture = (n: number) => Uint8Array.of(0x89, 0x50, 0xff, 0, n);
const lesson = 'course/start';
const manifest = 'course/RC5.yaml';
const slide = (name: string) => `${lesson}/${name}.md`;
const course = (names: string[], buildTime: number) =>
  YAML.stringify({
    courseTitle: 'Birds',
    courseId: 'https://example.com/birds',
    buildTime: `2026-01-0${buildTime}T00:00:00.000Z`,
    blocks: [
      {
        blockName: 'birds',
        aus: [
          {
            auName: 'Start',
            dirPath: lesson,
            slides: names.map((name) => ({
              slideTitle: name,
              filepath: slide(name),
            })),
          },
        ],
      },
    ],
  });

const base: Files = {
  [manifest]: course(['first', 'second', 'dropped', 'old'], 1),
  [slide('first')]: '# First\n\nBase\n',
  [slide('second')]: '# Second\n\nBase\n',
  [slide('dropped')]: '# Dropped\n',
  [slide('old')]: '# Old\n\nBase\n',
  'media/only/bird.png': picture(1),
  'media/shared.png': picture(1),
  '.gitignore': '*.log\n',
};
const without = (files: Files, ...names: string[]): Files =>
  Object.fromEntries(
    Object.entries(files).filter(([name]) => !names.includes(name)),
  );
const mine: Files = {
  ...without(base, slide('old')),
  [manifest]: course(['first', 'second', 'dropped', 'new'], 2),
  [slide('first')]: '# First\r\n\r\nMine, no end',
  [slide('new')]: '# Old\n\nBase\n',
  'media/shared.png': picture(2),
};
const theirs: Files = {
  ...without(base, slide('dropped'), 'media/only/bird.png'),
  [manifest]: course(['first', 'second', 'old', 'added'], 3),
  [slide('first')]: '# First\n\nTheirs  \n',
  [slide('second')]: '# Second\n\nTheirs\n',
  [slide('old')]: '# Old\n\nTheirs\n',
  [slide('added')]: '# Added\n',
  'media/shared.png': picture(3),
  'media/new/run.log': 'ignored\n',
};

let disk: ReturnType<typeof createFsFromVolume>;
let repo: { fs: typeof disk; dir: string; gitdir: string };
let project: ReviewProject;
let commits: Record<'base' | 'mine' | 'theirs', string>;
/** Runs around each change of the app on the disk, and can stop it. */
let onChange: (when: 'before' | 'after', path: string) => unknown;
/** The contents that a commit holds as programs. */
const programs = new Set<unknown>();

const commit = async (files: Files, parent: string[]) => {
  const treeAt = async (prefix: string): Promise<string> => {
    const tree: git.TreeEntry[] = [];
    const names = Object.keys(files)
      .filter((file) => file.startsWith(prefix))
      .map((file) => file.slice(prefix.length).split('/')[0]);
    for (const path of new Set(names)) {
      const content = files[prefix + path];
      const isTree = content === undefined;
      const oid = isTree
        ? await treeAt(`${prefix}${path}/`)
        : await git.writeBlob({ ...repo, blob: Buffer.from(content) });
      const isProgram = programs.has(content);
      const mode = isTree ? '040000' : isProgram ? '100755' : '100644';
      tree.push({ path, mode, type: isTree ? 'tree' : 'blob', oid });
    }
    return git.writeTree({ ...repo, tree });
  };
  return git.commit({
    ...repo,
    parent,
    tree: await treeAt(''),
    message: 'Side',
    author,
    noUpdateBranch: true,
  });
};
/** Everything on the disk that is not the data of Git. */
const onDisk = () => {
  const found: Record<string, string> = {};
  const walk = (folder: string) => {
    for (const name of disk.readdirSync(`${dir}/${folder}`).map(String)) {
      const file = folder + name;
      if (file === '.git') continue;
      if (disk.lstatSync(`${dir}/${file}`).isDirectory()) {
        found[`${file}/`] = 'folder';
        walk(`${file}/`);
      } else found[file] = read(file);
    }
  };
  walk('');
  return found;
};
const read = (file: string) =>
  Buffer.from(disk.readFileSync(`${dir}/${file}`)).toString('hex');
const hex = (content: string | Uint8Array) =>
  Buffer.from(content).toString('hex');
const committed = async (oid: string) => {
  const found: Record<string, string> = {};
  for (const filepath of await git.listFiles({ ...repo, ref: oid })) {
    const { blob } = await git.readBlob({ ...repo, oid, filepath });
    found[filepath] = Buffer.from(blob).toString('hex');
  }
  return found;
};
const filesOnly = (files: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(files).filter(([name]) => !name.endsWith('/')),
  );
const tip = () => git.resolveRef({ ...repo, ref: 'HEAD' });
const write = (file: string, text: string) =>
  disk.writeFileSync(`${dir}/${file}`, text);

const diverge = async (own = mine, other = theirs, original = base) => {
  const first = await commit(original, []);
  commits = {
    base: first,
    mine: await commit(own, [first]),
    theirs: await commit(other, [first]),
  };
  await git.writeRef({ ...repo, ref: 'refs/heads/main', value: commits.mine });
  await git.checkout({ ...repo, ref: 'main' });
};
const start = async (own = mine, other = theirs, original = base) => {
  await diverge(own, other, original);
  return startReview(project, { branch: 'main', commits, description: 'main' });
};
const pull = (attemptMerge: boolean) =>
  pullIncoming(
    { ...project, filesOf: () => project.fs },
    { commit: commits.theirs, description: 'main' },
    { branch: 'main', attemptMerge },
  );
const state = async (decisions: Decision[] = []) => {
  const found = await readPullReview(project, decisions);
  if (found.status !== 'open' && found.status !== 'halfway')
    throw new Error(`The review is ${found.status}.`);
  return found;
};
const decide = async (choice: Decision['choice']) =>
  (await state()).items.map(({ id }) => ({ id, choice }));
const apply = async (choice: Decision['choice'] = 'theirs') =>
  applyReview(project, { commits, decisions: await decide(choice), author });

beforeEach(async () => {
  disk = createFsFromVolume(new Volume());
  // The Git library holds one lock for each path, and another program does not
  // wait for it, so it writes the path in another way.
  repo = { fs: disk, dir, gitdir: `${dir}/../project/.git` };
  onChange = () => undefined;
  const promises = new Proxy(disk.promises, {
    get(target, method) {
      const original = Reflect.get(target, method);
      const isWrite = ['writeFile', 'unlink', 'mkdir', 'rmdir'].includes(
        String(method),
      );
      if (!isWrite) return original;
      return async (path: string, ...args: unknown[]) => {
        await onChange('before', path);
        // The bundle has byte arrays of its own, which this disk does not know.
        if (ArrayBuffer.isView(args[0]))
          args[0] = Buffer.from(
            args[0].buffer,
            args[0].byteOffset,
            args[0].byteLength,
          );
        const result = await Reflect.apply(original, target, [path, ...args]);
        await onChange('after', path);
        return result;
      };
    },
  });
  const fs = { promises };
  project = {
    git,
    fs,
    dir,
    gitdir,
    readStatus: () => git.statusMatrix({ fs, dir, gitdir, refresh: false }),
  };
  await git.init({ ...repo, defaultBranch: 'main' });
  await git.setConfig({ ...repo, path: 'user.name', value: author.name });
  await git.setConfig({ ...repo, path: 'user.email', value: author.email });
});

afterEach(() => {
  programs.clear();
  jest.restoreAllMocks();
});

/** What the project holds once their side is taken for every question. */
const expected = (): Files => ({
  [slide('first')]: theirs[slide('first')],
  [slide('second')]: theirs[slide('second')],
  [slide('new')]: theirs[slide('old')],
  [slide('added')]: theirs[slide('added')],
  'media/shared.png': picture(3),
  'media/new/run.log': 'ignored\n',
  '.gitignore': '*.log\n',
});
const expectApplied = async () => {
  const head = await tip();
  const { [manifest]: yaml, ...files } = await committed(head);
  expect(files).toEqual(
    Object.fromEntries(
      Object.entries(expected()).map(([name, content]) => [name, hex(content)]),
    ),
  );
  expect(Buffer.from(yaml, 'hex').toString()).toBe(
    course(['first', 'second', 'new', 'added'], 3),
  );
  expect(filesOnly(onDisk())).toEqual(await committed(head));
  const { commit } = await git.readCommit({ ...repo, oid: head });
  expect(commit.parent).toEqual([commits.mine, commits.theirs]);
  const rows = await git.statusMatrix(repo);
  expect(rows.filter(([, ...row]) => row.join() !== '1,1,1')).toEqual([]);
  expect(await hasOpenReview(project)).toBe(false);
};

describe('Starting a review', () => {
  it('leaves a note, and every file, the index and the branch as they are', async () => {
    const changed: string[] = [];
    onChange = (_when, path) => changed.push(path);
    expect(await start()).toEqual({ status: 'review' });
    expect(new Set(changed)).toEqual(new Set([note]));
    expect(filesOnly(onDisk())).toEqual(await committed(commits.mine));
    expect(await tip()).toBe(commits.mine);
    expect(await state()).toMatchObject({
      status: 'open',
      isReady: false,
      refusals: [],
      items: [
        { kind: 'slide', title: 'first', options: ['mine', 'theirs', 'both'] },
        { kind: 'file', title: 'media/shared.png' },
      ],
    });
  });

  it('applies what has no question at once', async () => {
    const own = { ...base, [manifest]: course(['first', 'second'], 2) };
    const other = { ...base, [manifest]: course(['first', 'second'], 3) };
    const original = { ...base, [manifest]: course(['first', 'second'], 1) };
    expect(await start(own, other, original)).toEqual({ status: 'pulled' });
    expect((await committed(await tip()))[manifest]).toBe(hex(other[manifest]));
    expect(await hasOpenReview(project)).toBe(false);
  });

  it('waits for the name of the author when the project has none', async () => {
    await git.setConfig({ ...repo, path: 'user.name', value: undefined });
    const files = { ...base, [manifest]: course(['first'], 1) };
    const own = { ...files, [manifest]: course(['first'], 2) };
    const other = { ...files, [manifest]: course(['first'], 3) };
    expect(await start(own, other, files)).toEqual({ status: 'review' });
    expect(await state()).toMatchObject({ items: [], isReady: true });
    expect(await apply()).toMatchObject({ status: 'applied' });
  });

  it('refuses a project whose line ends Git converts, without a note', async () => {
    await git.setConfig({ ...repo, path: 'core.autocrlf', value: 'true' });
    expect(await start()).toEqual({
      status: 'refused',
      reason: 'cannotReview',
    });
    expect(disk.existsSync(note)).toBe(false);
  });

  it.each(['before', 'after'] as const)(
    'leaves no note or a whole one when it stops %s the write',
    async (moment) => {
      onChange = (when, path) => {
        if (when === moment && path === note) throw new Error('Stopped');
      };
      await expect(start()).rejects.toThrow('Stopped');
      onChange = () => undefined;
      expect(filesOnly(onDisk())).toEqual(await committed(commits.mine));
      expect(await hasOpenReview(project)).toBe(moment === 'after');
    },
  );
});

describe('A note', () => {
  beforeEach(() => start());

  it('counts as none while it is empty', async () => {
    disk.writeFileSync(note, '');
    expect(await readPullReview(project, [])).toEqual({ status: 'none' });
  });

  it.each(['{"version":1', '{"version":2}'])(
    'that cannot be read holds other work back until it is removed: %s',
    async (text) => {
      disk.writeFileSync(note, text);
      expect(await readPullReview(project, [])).toEqual({
        status: 'unreadable',
        reason: 'note',
      });
      expect(await hasOpenReview(project)).toBe(true);
      await endReview(project);
      expect(await hasOpenReview(project)).toBe(false);
    },
  );

  it('is outdated on another branch and commit, and open again after it', async () => {
    await git.commit({ ...repo, author, message: 'Other' });
    expect(await readPullReview(project, [])).toEqual({
      status: 'outdated',
      isHalfway: false,
      commits,
    });
    expect(await hasOpenReview(project)).toBe(false);
    expect(
      await applyReview(project, { commits, decisions: [], author }),
    ).toMatchObject({ status: 'refused', reason: 'outdated' });
    await git.writeRef({
      ...repo,
      ref: 'refs/heads/main',
      value: commits.mine,
      force: true,
    });
    expect(await state()).toMatchObject({ status: 'open' });
    await git.branch({ ...repo, ref: 'other', checkout: true });
    expect(await hasOpenReview(project)).toBe(false);
  });

  it('is removed by the end of the pull, and nothing else changes', async () => {
    const before = onDisk();
    const changed: string[] = [];
    onChange = (_when, path) => changed.push(path);
    await endReview(project);
    expect(new Set(changed)).toEqual(new Set([note]));
    expect(onDisk()).toEqual(before);
    expect(await readPullReview(project, [])).toEqual({ status: 'none' });
  });
});

describe('Applying', () => {
  it('commits exactly the checked files with both commits as parents', async () => {
    await start();
    expect(await apply()).toEqual({ status: 'applied' });
    await expectApplied();
    expect(onDisk()).not.toHaveProperty(['media/only/']);
  });

  it('joins both histories when every answer keeps the own version', async () => {
    const own = { ...base, 'media/shared.png': picture(2) };
    const other = { ...base, 'media/shared.png': picture(3) };
    await start(own, other);
    expect(await apply('mine')).toMatchObject({ status: 'applied' });
    expect(await committed(await tip())).toEqual(await committed(commits.mine));
    const { commit } = await git.readCommit({ ...repo, oid: await tip() });
    expect(commit.parent).toEqual([commits.mine, commits.theirs]);
  });

  it('needs an answer to every question', async () => {
    await start();
    const [one] = await decide('mine');
    expect(
      await applyReview(project, { commits, decisions: [one], author }),
    ).toEqual({
      status: 'refused',
      reason: 'undecided',
    });
  });

  /** What another program can do before the first file is written. */
  const edits: [string, () => unknown, object][] = [
    [
      'edited a file that the pull changes',
      () => write(slide('second'), '# By hand\n'),
      { reason: 'changedFiles', files: [slide('second')] },
    ],
    [
      'edited it with the same size and time',
      () => {
        const file = `${dir}/${slide('second')}`;
        const { atime, mtime } = disk.statSync(file);
        write(slide('second'), '# Second\n\nEdit\n');
        disk.utimesSync(file, atime, mtime);
      },
      { reason: 'changedFiles', files: [slide('second')] },
    ],
    [
      'edited another file',
      () => write('.gitignore', '*.tmp\n'),
      { reason: 'changedFiles', files: ['.gitignore'] },
    ],
    [
      'deleted a file',
      () => disk.unlinkSync(`${dir}/${slide('second')}`),
      { reason: 'changedFiles', files: [slide('second')] },
    ],
    [
      'made an unlisted file at the path of a new slide',
      () => write(slide('added'), 'by hand'),
      { reason: 'filesInTheWay', files: [slide('added')] },
    ],
    [
      'made an empty one there',
      () => write(slide('added'), ''),
      { reason: 'filesInTheWay', files: [slide('added')] },
    ],
    [
      'made an ignored file at the path of a new one',
      () => {
        disk.mkdirSync(`${dir}/media/new`);
        write('media/new/run.log', 'by hand');
      },
      { reason: 'filesInTheWay', files: ['media/new/run.log'] },
    ],
  ];
  it.each(edits)(
    'writes nothing when somebody %s',
    async (_name, edit, why) => {
      await start();
      const decisions = await decide('theirs');
      edit();
      const before = onDisk();
      const saved = disk.readFileSync(note, 'utf8');
      expect(
        await applyReview(project, { commits, decisions, author }),
      ).toEqual({
        status: 'refused',
        ...why,
      });
      expect(onDisk()).toEqual(before);
      expect(disk.readFileSync(note, 'utf8')).toBe(saved);
    },
  );

  it('changes a name that differs only in capitals', async () => {
    const original = { 'Notes.txt': 'base\n', 'pic.png': picture(1) };
    await start(
      { ...original, 'pic.png': picture(2) },
      { 'notes.txt': 'base\n', 'pic.png': picture(3) },
      original,
    );
    const order: string[] = [];
    onChange = (when, path) => {
      if (when === 'after' && /notes/i.test(path)) order.push(path);
    };
    expect(await apply()).toMatchObject({ status: 'applied' });
    expect(order).toEqual([`${dir}/Notes.txt`, `${dir}/notes.txt`]);
  });
});

describe('When the app stops while it applies', () => {
  /** The changes on the disk that are not objects of Git, in their order. */
  const isStep = (path: string) => !path.startsWith(`${gitdir}/objects`);
  /** Runs Apply until a step, after which nothing gets to the disk any more. */
  const stopAt = async (at: number, moment: 'before' | 'after') => {
    let count = 0;
    let isDead = false;
    onChange = (when, path) => {
      if (!isDead && isStep(path) && when === moment) isDead = count++ === at;
      if (isDead) throw new Error('Stopped');
    };
    const decisions = await decide('theirs');
    await applyReview(project, { commits, decisions, author }).catch(
      () => undefined,
    );
    onChange = () => undefined;
    return isDead;
  };
  /** Asserts what holds after each stop until Apply gets through. */
  const atEachStop = async (
    moment: 'before' | 'after',
    check: () => Promise<void>,
  ) => {
    await start();
    const saved = new Map<string, Buffer>();
    const save = (folder: string) => {
      for (const name of disk.readdirSync(folder).map(String)) {
        const path = `${folder}/${name}`;
        if (disk.lstatSync(path).isDirectory()) save(path);
        else saved.set(path, Buffer.from(disk.readFileSync(path)));
      }
    };
    save(dir);
    let stops = 0;
    for (; await stopAt(stops, moment); stops++) {
      await check();
      disk.rmSync(dir, { recursive: true });
      for (const [path, bytes] of saved) {
        disk.mkdirSync(path.slice(0, path.lastIndexOf('/')), {
          recursive: true,
        });
        disk.writeFileSync(path, bytes);
      }
    }
    expect(stops).toBeGreaterThan(10);
  };

  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  const moments = ['before', 'after'] as const;
  it.each(moments)(
    'goes on from %s every step',
    async (moment) => {
      await atEachStop(moment, async () => {
        const { status } = await readPullReview(project, []);
        if (status !== 'none')
          expect(
            await applyReview(project, {
              commits,
              decisions: await decide('theirs'),
              author,
            }),
          ).toMatchObject({ status: 'applied' });
        await expectApplied();
      });
    },
    60_000,
  );

  it.each(moments)(
    'goes back from %s every step',
    async (moment) => {
      await atEachStop(moment, async () => {
        const found = await readPullReview(project, []);
        if (found.status === 'none') return expectApplied();
        if (found.status === 'halfway' && found.isCommitted) {
          await expect(putBack(project)).rejects.toThrow('committed');
          return undefined;
        }
        expect(await putBack(project)).toEqual([]);
        expect(filesOnly(onDisk())).toEqual(await committed(commits.mine));
        expect(onDisk()).not.toHaveProperty(['media/new/']);
        expect(await tip()).toBe(commits.mine);
        expect(await state()).toMatchObject({ status: 'open' });
        return undefined;
      });
    },
    60_000,
  );

  /** Stops when the branch holds the merge and the index does not. */
  const stopAfterCommit = async () => {
    onChange = (when, path) => {
      if (when === 'after' && path === `${gitdir}/refs/heads/main`)
        onChange = () => {
          throw new Error('Stopped');
        };
    };
    const decisions = await decide('theirs');
    await applyReview(project, { commits, decisions, author }).catch(
      () => undefined,
    );
    onChange = () => undefined;
  };

  it('lets nobody commit while the index misses the files of the merge', async () => {
    await start();
    await stopAfterCommit();
    expect(await tip()).not.toBe(commits.mine);
    expect(await hasOpenReview(project)).toBe(true);
    expect(await state()).toMatchObject({ isCommitted: true, isReady: true });
    expect(await apply()).toEqual({ status: 'applied' });
    await expectApplied();
  });

  it('leaves the index to the author when somebody staged a file since', async () => {
    await start();
    await stopAfterCommit();
    write('own.md', 'staged since');
    await git.add({ ...repo, filepath: 'own.md' });
    const index = disk.readFileSync(`${gitdir}/index`);
    const { '.gitignore': _same, ...changed } = expected();
    const outcome = await apply();
    expect(outcome.status).toBe('applied');
    expect('notStaged' in outcome && outcome.notStaged?.sort()).toEqual(
      [
        manifest,
        slide('dropped'),
        'media/only/bird.png',
        ...Object.keys(changed),
      ].sort(),
    );
    expect(disk.readFileSync(`${gitdir}/index`)).toEqual(index);

    // A commit of this index would take the merge back, so the list stays.
    expect(await hasOpenReview(project)).toBe(true);
    expect((await apply()).status).toBe('applied');
    expect(await hasOpenReview(project)).toBe(true);
    for (const file of Object.keys(await committed(await tip())))
      await git.add({ ...repo, filepath: file, force: true });
    for (const file of [slide('dropped'), 'media/only/bird.png'])
      await git.remove({ ...repo, filepath: file });
    expect(await apply()).toEqual({ status: 'applied' });
    expect(await hasOpenReview(project)).toBe(false);
  });

  /** Stops right after a file was written. */
  const stopAfter = async (file: string) => {
    onChange = (when, path) => {
      if (when === 'after' && path === `${dir}/${file}`)
        onChange = () => {
          throw new Error('Stopped');
        };
    };
    const decisions = await decide('theirs');
    await expect(
      applyReview(project, { commits, decisions, author }),
    ).rejects.toThrow('Stopped');
    onChange = () => undefined;
    expect(await state()).toMatchObject({ status: 'halfway', isReady: true });
  };

  it('takes a new file without text for one that was not written', async () => {
    await start();
    await stopAfter(slide('second'));
    write(slide('added'), '');
    expect(await apply()).toMatchObject({ status: 'applied' });
    await expectApplied();
  });

  it('keeps and names a file that was edited since', async () => {
    await start();
    await stopAfter(slide('second'));
    write(slide('second'), 'by hand');
    expect(await apply()).toEqual({
      status: 'halfway',
      files: [slide('second')],
    });
    expect(await putBack(project)).toEqual([slide('second')]);
    expect(disk.readFileSync(`${dir}/${slide('second')}`, 'utf8')).toBe(
      'by hand',
    );
    write(slide('second'), String(mine[slide('second')]));
    expect(filesOnly(onDisk())).toEqual(await committed(commits.mine));
  });

  it('never says that nothing was applied when a second try is refused', async () => {
    await start();
    await stopAfter(slide('first'));
    write(slide('second'), 'edited since');
    const edited = await apply();
    expect(edited).toEqual({ status: 'halfway', files: [slide('second')] });
    write(slide('second'), String(mine[slide('second')]));
    const cannot = await applyReview(
      { ...project, canChange: async () => false },
      { commits, decisions: [], author },
    );
    for (const outcome of [edited, cannot]) {
      const message = applyFailure(outcome, true);
      expect(message).toMatch(/hold the result.*"Go back to my version"/);
      expect(message).not.toMatch(/nothing was applied/i);
    }
    expect(await apply()).toEqual({ status: 'applied' });
  });

  it('keeps the files when the last commit cannot be read', async () => {
    await start();
    await stopAfter(slide('second'));
    const before = onDisk();
    const { oid } = await git.hashBlob({
      object: Buffer.from(mine[slide('second')]),
    });
    disk.unlinkSync(`${gitdir}/objects/${oid.slice(0, 2)}/${oid.slice(2)}`);
    await expect(putBack(project)).rejects.toThrow('Could not find');
    expect(onDisk()).toHaveProperty([slide('second')], before[slide('second')]);
    expect(await hasOpenReview(project)).toBe(true);
  });

  it('goes on with the answers it was stopped with, and cannot be ended', async () => {
    await start();
    await stopAfter(slide('second'));
    await expect(endReview(project)).rejects.toThrow('Go back');
    expect(await hasOpenReview(project)).toBe(true);
    const decisions = await decide('mine');
    expect(
      await applyReview(project, { commits, decisions, author }),
    ).toMatchObject({
      status: 'applied',
    });
    await expectApplied();
  });

  it('goes back to the last commit when another program made one', async () => {
    await start();
    await stopAfter(slide('second'));
    await git.commit({ ...repo, author, message: 'Another program' });
    const other = await tip();
    expect(await readPullReview(project, [])).toEqual({
      status: 'outdated',
      isHalfway: true,
      commits,
    });
    expect(await hasOpenReview(project)).toBe(true);
    expect(await applyAgain()).toMatchObject({ reason: 'outdated' });
    expect(await putBack(project)).toEqual([]);
    expect(filesOnly(onDisk())).toEqual(await committed(other));
    expect(await readPullReview(project, [])).toEqual({ status: 'none' });
  });
  const applyAgain = () =>
    applyReview(project, { commits, decisions: [], author });
});

describe('While it applies, another program', () => {
  /** Runs once, right after a file of the project was written. */
  const during = (file: string, run: () => unknown) => {
    onChange = async (when, path) => {
      if (when !== 'after' || path !== `${dir}/${file}`) return;
      onChange = () => undefined;
      await run();
    };
  };

  beforeEach(async () => {
    await start();
  });

  it('that makes a commit is not written over', async () => {
    let other = '';
    during(slide('second'), async () => {
      other = await git.commit({ ...repo, author, message: 'Other' });
    });
    expect(await apply()).toEqual({
      status: 'halfway',
      commit: { status: 'refused', reason: 'otherCommit' },
    });
    expect(await tip()).toBe(other);
    expect(await putBack(project)).toEqual([]);
    expect(filesOnly(onDisk())).toEqual(await committed(other));
  });

  it('that edits a file before its turn keeps its text', async () => {
    during(manifest, () => write(slide('first'), 'by hand'));
    expect(await apply()).toEqual({
      status: 'halfway',
      files: [slide('first')],
    });
    expect(await tip()).toBe(commits.mine);
    expect(await putBack(project)).toEqual([slide('first')]);
    expect(disk.readFileSync(`${dir}/${slide('first')}`, 'utf8')).toBe(
      'by hand',
    );
  });

  it('that edits a file after its turn is not in the commit', async () => {
    during(slide('second'), () => write(slide('second'), 'by hand'));
    expect(await apply()).toEqual({
      status: 'halfway',
      commit: {
        status: 'refused',
        reason: 'changed',
        files: [slide('second')],
      },
    });
    expect(await tip()).toBe(commits.mine);
    expect(read(slide('second'))).toBe(hex('by hand'));
  });
});

describe('What the note says is not taken for granted', () => {
  const name = 'one.md';
  const pair = (own: Files, other: Files) =>
    start(
      { [name]: 'mine', ...own },
      { [name]: 'theirs', ...other },
      {
        [name]: 'base',
      },
    );
  /** Stops at a change on the disk, after which nothing else is written. */
  const stopAt = async (
    isPlace: (when: 'before' | 'after', path: string) => boolean,
  ) => {
    const decisions = await decide('theirs');
    onChange = (when, path) => {
      if (!isPlace(when, path)) return;
      onChange = () => {
        throw new Error('Stopped');
      };
      throw new Error('Stopped');
    };
    await applyReview(project, { commits, decisions, author }).catch(
      () => undefined,
    );
    onChange = () => undefined;
  };
  const ownTip = () =>
    String(disk.readFileSync(`${gitdir}/refs/heads/main`)).trim();
  const isCommitted = () => ownTip() !== commits.mine;
  const removeObject = (oid: string) =>
    disk.unlinkSync(`${gitdir}/objects/${oid.slice(0, 2)}/${oid.slice(2)}`);
  const changeNote = (change: (saved: { commits: object }) => object) =>
    disk.writeFileSync(
      note,
      JSON.stringify(change(JSON.parse(String(disk.readFileSync(note))))),
    );
  const again = () => applyReview(project, { commits, decisions: [], author });

  beforeEach(() => {
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('keeps what was staged after the index was replaced', async () => {
    await pair({}, {});
    await stopAt(
      (when, path) => when === 'before' && path === note && isCommitted(),
    );
    write(name, 'mine');
    await git.add({ ...repo, filepath: name });
    expect(await again()).toEqual({ status: 'applied' });
    expect(await git.statusMatrix(repo)).toEqual([[name, 1, 2, 2]]);
  });

  it('does not take the merge of another program for its own', async () => {
    await pair({}, {});
    await stopAt((when, path) => when === 'after' && path === note);
    const other = await commit({ [name]: 'custom' }, [
      commits.mine,
      commits.theirs,
    ]);
    const ref = 'refs/heads/main';
    await git.writeRef({ ...repo, ref, value: other, force: true });
    const index = disk.readFileSync(`${gitdir}/index`);
    expect(await again()).toEqual({ status: 'refused', reason: 'outdated' });
    expect(disk.readFileSync(`${gitdir}/index`)).toEqual(index);
    expect(read(name)).toBe(hex('mine'));
    expect(await hasOpenReview(project)).toBe(true);
  });

  it('keeps the way back on a branch that has the commit of the remote', async () => {
    await pair({}, {});
    await stopAt((when, path) => when === 'after' && path === `${dir}/${name}`);
    const merged = await commit({ [name]: 'mine' }, [
      commits.mine,
      commits.theirs,
    ]);
    const value = await commit({ [name]: 'mine', 'new.md': 'new' }, [merged]);
    await git.writeRef({ ...repo, ref: 'refs/heads/other', value });
    await git.checkout({ ...repo, ref: 'other' });
    expect(read(name)).toBe(hex('theirs'));
    expect(await readPullReview(project, [])).toEqual({
      status: 'outdated',
      isHalfway: true,
      commits,
    });
    await expect(endReview(project)).rejects.toThrow('Go back');
    expect(await putBack(project)).toEqual([]);
    expect(read(name)).toBe(hex('mine'));
  });

  /** Stops when the branch holds the merge and the index does not. */
  const stopBeforeIndex = () =>
    stopAt((when, path) => when === 'before' && path === `${gitdir}/index`);

  it('still waits for its index on a new branch at the same commit', async () => {
    await pair({}, { 'new.md': 'new' });
    await stopBeforeIndex();
    await git.branch({ ...repo, ref: 'other' });
    const value = 'refs/heads/other';
    const head = { ...repo, ref: 'HEAD', value, symbolic: true, force: true };
    await git.writeRef(head);
    expect(await hasOpenReview(project)).toBe(true);
    expect(await again()).toEqual({ status: 'applied' });
    expect(await git.statusMatrix(repo)).toEqual([
      ['new.md', 1, 1, 1],
      [name, 1, 1, 1],
    ]);
  });

  it('ends a pull that is committed without the commit of the remote', async () => {
    await pair({}, {});
    await stopBeforeIndex();
    removeObject(commits.theirs);
    expect(await state()).toMatchObject({ isCommitted: true, isReady: true });
    expect(await again()).toEqual({ status: 'applied' });
    expect(await git.statusMatrix(repo)).toEqual([[name, 1, 1, 1]]);
  });

  it('changes no index when the branch moves in the last moment', async () => {
    await pair({}, {});
    await stopBeforeIndex();
    const index = Buffer.from(disk.readFileSync(`${gitdir}/index`));
    const replaceIndex = async (
      change: (current: Uint8Array) => Promise<Uint8Array>,
    ) => {
      await git.commit({ ...repo, author, message: 'Later' });
      disk.writeFileSync(`${gitdir}/index`, await change(index));
    };
    await expect(
      applyReview(
        { ...project, replaceIndex },
        { commits, decisions: [], author },
      ),
    ).rejects.toThrow('changed the branch');
    expect(disk.readFileSync(`${gitdir}/index`)).toEqual(index);
    expect(disk.existsSync(note)).toBe(true);
  });

  it('is over once the history holds the commit that it made', async () => {
    await pair({}, {});
    await stopAt(
      (when, path) => when === 'before' && path === note && isCommitted(),
    );
    await git.commit({ ...repo, author, message: 'Later' });
    expect(await readPullReview(project, [])).toEqual({ status: 'none' });
  });

  it('refuses another common commit than the one of both sides', async () => {
    await pair({}, {});
    const decisions = await decide('mine');
    changeNote((saved) => ({
      ...saved,
      commits: { ...saved.commits, base: commits.mine },
    }));
    const changed = { ...commits, base: commits.mine };
    expect(await applyReview(project, { commits, decisions, author })).toEqual({
      status: 'refused',
      reason: 'outdated',
    });
    expect(
      await applyReview(project, { commits: changed, decisions, author }),
    ).toEqual({ status: 'refused', reason: 'unreadable' });
    expect(await readPullReview(project, [])).toEqual({
      status: 'unreadable',
      reason: 'commits',
      isHalfway: false,
    });
    expect(read(name)).toBe(hex('mine'));
  });

  it.each([['base'], ['theirs']] as const)(
    'finds that the commit %s is missing after it was read',
    async (side) => {
      await pair({}, {});
      const decisions = await decide('theirs');
      removeObject(commits[side]);
      expect(await readPullReview(project, [])).toEqual({
        status: 'unreadable',
        reason: 'commits',
        isHalfway: false,
      });
      const saved = disk.readFileSync(note, 'utf8');
      expect(
        await applyReview(project, { commits, decisions, author }),
      ).toEqual({ status: 'refused', reason: 'unreadable' });
      expect(disk.readFileSync(note, 'utf8')).toBe(saved);
      expect(read(name)).toBe(hex('mine'));
    },
  );

  it.each(['../out.md', '/out.md', '.git/config', 'a//b.md', 'a\\b.md'])(
    'touches nothing for a file at %s',
    async (place) => {
      await pair({}, {});
      await stopAt((when, path) => when === 'after' && path === note);
      changeNote((saved) => ({
        ...saved,
        applying: { decisions: [], files: { [place]: null } },
      }));
      const changed: string[] = [];
      onChange = (_when, path) => changed.push(path);
      expect(await readPullReview(project, [])).toMatchObject({
        status: 'unreadable',
        reason: 'note',
      });
      await expect(putBack(project)).rejects.toThrow('cannot be read');
      expect(changed).toEqual([]);
    },
  );

  /** Makes the note plan the text that a file of the author has by now. */
  const planOf = async (file: string) => {
    const { oid } = await git.hashBlob({ object: Buffer.from('by hand') });
    const saved = JSON.parse(String(disk.readFileSync(note)));
    saved.applying.files[file] = oid;
    disk.writeFileSync(note, JSON.stringify(saved));
  };
  it('goes neither on nor back with a file that the answers do not explain', async () => {
    await pair({ 'own.md': 'own' }, {});
    await stopAt((when, path) => when === 'after' && path === `${dir}/${name}`);
    write('own.md', 'by hand');
    await planOf('own.md');
    expect(await again()).toEqual({ status: 'refused', reason: 'unreadable' });
    expect(await putBack(project)).toEqual(['own.md']);
    expect(read('own.md')).toBe(hex('by hand'));
    expect(read(name)).toBe(hex('mine'));
  });

  it('names every written file when the commit of the remote is gone', async () => {
    await pair({}, {});
    await stopAt((when, path) => when === 'after' && path === `${dir}/${name}`);
    removeObject(commits.theirs);
    const unreadable = { status: 'unreadable', reason: 'commits' };
    expect(await readPullReview(project, [])).toEqual({
      ...unreadable,
      isHalfway: true,
    });
    await expect(endReview(project)).rejects.toThrow('Go back');
    expect(await putBack(project)).toEqual([name]);
    expect(read(name)).toBe(hex('theirs'));
    expect(await readPullReview(project, [])).toEqual({
      ...unreadable,
      isHalfway: false,
    });
    await endReview(project);
    expect(await hasOpenReview(project)).toBe(false);
  });

  it('does not go through a link to a place outside the project', async () => {
    await pair({ 'media/a.md': 'own' }, { 'media/b.md': 'new' });
    await stopAt((when, path) => when === 'after' && path === `${dir}/${name}`);
    disk.mkdirSync('/outside');
    for (const file of ['a.md', 'b.md'])
      disk.renameSync(`${dir}/media/${file}`, `/outside/${file}`);
    disk.rmdirSync(`${dir}/media`);
    disk.symlinkSync('/outside', `${dir}/media`);
    await expect(putBack(project)).rejects.toThrow('media');
    expect(disk.readdirSync('/outside')).toEqual(['a.md', 'b.md']);
    expect(read(name)).toBe(hex('theirs'));
  });

  it('keeps an edit of a file whose name only changed its case', async () => {
    await start(
      { 'Notes.txt': 'base', [name]: 'mine' },
      { 'notes.txt': 'base', [name]: 'theirs' },
      { 'Notes.txt': 'base', [name]: 'base' },
    );
    await stopAt(
      (when, path) => when === 'after' && path === `${dir}/notes.txt`,
    );
    write('notes.txt', 'by hand');
    // A disk that ignores case finds the file by its old name as well.
    const promises = new Proxy(project.fs.promises, {
      get(target, method) {
        const original = Reflect.get(target, method);
        if (typeof original !== 'function') return original;
        return (path: string, ...rest: unknown[]) =>
          Reflect.apply(original, target, [
            path === `${dir}/Notes.txt` ? `${dir}/notes.txt` : path,
            ...rest,
          ]);
      },
    });
    expect(await putBack({ ...project, fs: { promises } })).toEqual([
      'notes.txt',
    ]);
    expect(read('notes.txt')).toBe(hex('by hand'));
    expect(disk.existsSync(`${dir}/Notes.txt`)).toBe(false);
  });

  it('leaves a new file that no commit knows out of the merge', async () => {
    await pair({}, {});
    write('draft.md', 'draft');
    expect(await apply()).toEqual({ status: 'applied' });
    expect(read('draft.md')).toBe(hex('draft'));
    expect(await committed(await tip())).toEqual({ [name]: hex('theirs') });
  });
});

describe('Pulling changes of both sides', () => {
  const text = (file: string) => String(disk.readFileSync(`${dir}/${file}`));
  const lessons = (...folders: [string, string[]][]) =>
    YAML.stringify({
      courseTitle: 'Birds',
      courseId: 'https://example.com/birds',
      blocks: [
        {
          blockName: 'birds',
          aus: folders.map(([dirPath, names]) => ({
            auName: dirPath,
            dirPath,
            slides: names.map((name) => ({
              slideTitle: name,
              filepath: `${dirPath}/${name}.md`,
            })),
          })),
        },
      ],
    });
  const [near, far] = ['course/near', 'course/far'];
  const twoLessons: Files = {
    [manifest]: lessons([near, ['one', 'two']], [far, ['three']]),
    [`${near}/one.md`]: '# One\n',
    [`${near}/two.md`]: '# Two\n',
    [`${far}/three.md`]: '# Three\n',
  };
  const moved: Files = {
    ...without(twoLessons, `${near}/two.md`),
    [manifest]: lessons([near, ['one']], [far, ['three', 'two']]),
    [`${far}/two.md`]: '# Two\n',
  };
  const edited: Files = {
    ...twoLessons,
    [manifest]: lessons([near, ['two', 'one']], [far, ['three']]),
    [`${near}/two.md`]: '# Two\n\nTheirs\n',
  };

  it('asks in the review, and changes nothing before the answers', async () => {
    await diverge();
    const before = onDisk();

    expect(await pull(false)).toEqual({ status: 'review' });

    expect(onDisk()).toEqual(before);
    expect(await tip()).toBe(commits.mine);
    expect(await pull(true)).toEqual({
      status: 'refused',
      reason: 'openReview',
    });
  });

  /** Both sides saved the first slide. */
  const [own, other] = ['Mine', 'Theirs'].map((name, i) => ({
    ...base,
    [manifest]: course(['first', 'second', 'dropped', 'old'], i + 2),
    [slide('first')]: `# First\n\n${name}\n`,
  }));

  it('leaves only the files with a question to Source Control', async () => {
    await diverge(own, other);

    expect(await pull(true)).toEqual({
      status: 'conflicts',
      files: [slide('first')],
    });

    expect(text(manifest)).toBe(other[manifest]);
    expect(text(slide('first'))).toBe(
      `<<<<<<< main\n${own[slide('first')]}=======\n${other[slide('first')]}>>>>>>> ${commits.theirs}\n`,
    );
    expect(await hasOpenReview(project)).toBe(false);
    expect(await tip()).toBe(commits.mine);
    const rows = await git.statusMatrix({ ...repo, refresh: false });
    expect(
      rows.filter(([, , now, staged]) => now !== staged).map(([file]) => file),
    ).toEqual([slide('first')]);
  });

  it('shows a question about a lesson as one, and both files with the option', async () => {
    await diverge(moved, edited, twoLessons);
    expect(await pull(false)).toEqual({ status: 'review' });
    const { items } = await state();
    expect(items.map(({ kind }) => kind)).toEqual(['lesson']);
    // The slide only moved, so neither answer removes it.
    expect(items[0].removed).toEqual({ mine: [], theirs: [] });
    // Taking the version that moved it drops what the other side wrote in it.
    expect(items[0].replaced).toMatchObject({
      mine: [],
      theirs: [{ kind: 'slide', change: 'edited' }],
    });
    await endReview(project);

    const outcome = await pull(true);

    expect(outcome).toMatchObject({
      status: 'conflicts',
      files: expect.arrayContaining([manifest]),
    });
    for (const side of [moved, edited])
      expect(text(manifest)).toContain(side[manifest]);
  });

  it.each(['theirs', 'both'] as const)(
    'names what an answer takes out of a course that cannot be read: %s',
    async (unread) => {
      const broken = 'courseTitle: [\n';
      const own = {
        ...twoLessons,
        [manifest]:
          unread === 'both' ? broken : twoLessons[manifest] + 'extra: 1\n',
        [`${near}/one.md`]: '# One\n\nMine\n',
        [`${near}/new.md`]: '# New\n',
      };
      const other = {
        ...twoLessons,
        [manifest]: `${broken}# Theirs\n`,
        [`${near}/one.md`]: '# One\n\nTheirs\n',
        [`${far}/added.md`]: '# Added\n',
      };
      await diverge(own, other, twoLessons);
      await pull(false);
      const [item, ...rest] = (await state()).items;
      expect(rest).toEqual([]);
      expect(item).toMatchObject({
        kind: 'course',
        warning: expect.stringContaining('cannot be read'),
      });

      const lost = (side: 'mine' | 'theirs') =>
        [...item.removed[side], ...item.replaced[side]].map(
          ({ path, change }) => [path, change],
        );
      const one = [`${near}/one.md`, 'edited'];
      expect(lost('mine')).toContainEqual(one);
      expect(lost('mine')).toContainEqual([`${near}/new.md`, 'added']);
      expect(lost('theirs')).toContainEqual(one);
      expect(lost('theirs')).toContainEqual([`${far}/added.md`, 'added']);
      // These slides are the same on both sides, so they stay.
      for (const side of ['mine', 'theirs'] as const)
        expect(String(lost(side))).not.toMatch(/two\.md|three\.md/);
      // Neither side names what only the other one has.
      expect(String(lost('mine'))).not.toContain('added.md');
      expect(String(lost('theirs'))).not.toContain('new.md');
    },
  );

  it('names a picture that the answer about a lesson takes out', async () => {
    const [picture, renamed] = [`${near}/pond.png`, `${far}/lake.png`];
    const old = { ...twoLessons, [`${near}/lake.png`]: 'Lake' };
    await diverge(
      { ...moved, [picture]: 'Pond', [renamed]: 'Lake' },
      { ...edited, [`${near}/lake.png`]: 'Lake' },
      old,
    );
    await pull(false);
    const { items } = await state();

    // The teammate still has the picture that only got another name.
    expect(items.map(({ removed }) => removed)).toEqual([
      {
        mine: [
          { kind: 'file', path: picture, title: picture, change: 'added' },
        ],
        theirs: [],
      },
    ]);
    const decisions = items.map(({ id }) => ({
      id,
      choice: 'theirs' as const,
    }));
    expect(await applyReview(project, { commits, decisions, author })).toEqual({
      status: 'applied',
    });
    expect(disk.existsSync(`${dir}/${picture}`)).toBe(false);
  });

  it('names what the answer to a removed lesson takes out', async () => {
    const own = {
      ...without(twoLessons, `${far}/three.md`),
      [manifest]: lessons([near, ['one', 'two']]),
    };
    const other = {
      ...twoLessons,
      [manifest]: lessons([near, ['one', 'two']], [far, ['three', 'four']]),
      [`${far}/three.md`]: '# Three\n\nTheirs\n',
      [`${far}/four.md`]: '# Four\n',
    };
    await diverge(own, other, twoLessons);
    await pull(false);
    const { items } = await state();
    const named = items.map(({ removed: { mine, theirs } }) => ({
      mine,
      theirs: theirs.map(({ kind, title, change }) => [kind, title, change]),
    }));
    expect(named).toEqual([
      {
        mine: [],
        theirs: [
          ['lesson', far, undefined],
          ['slide', 'three', 'edited'],
          ['slide', 'four', 'added'],
        ],
      },
    ]);
  });

  it('names a removed slide that the other side edited', async () => {
    await start({ ...base, [slide('dropped')]: '# Dropped\n\nMine\n' });
    const { items } = await state();
    const gone = items.find(({ kind }) => kind === 'removal');
    expect(gone?.removed).toMatchObject({
      mine: [{ kind: 'slide', title: 'dropped', change: 'edited' }],
      theirs: [],
    });
  });

  const mergeWith = (changes: Partial<ReviewProject>) =>
    pullIncoming(
      { ...project, ...changes, filesOf: () => project.fs },
      { commit: commits.theirs, description: 'main' },
      { branch: 'main', attemptMerge: true },
    );
  const commitAfter = async () => {
    write('after.md', 'After');
    await git.add({ ...repo, filepath: 'after.md' });
    return git.commit({ ...repo, author, message: 'After' });
  };

  describe.each(['merge', 'fast-forward'])('In a %s', (kind) => {
    const shared = { 'common.md': 'Base' };
    beforeEach(() =>
      diverge(
        kind === 'merge' ? { ...shared, 'mine.md': 'Mine' } : shared,
        { ...shared, 'theirs.md': 'Theirs' },
        shared,
      ),
    );

    it('a commit that another program makes stops the pull', async () => {
      let made = '';
      const canChange = async () => {
        made = await commitAfter();
        return true;
      };
      expect(await mergeWith({ canChange })).toEqual({
        status: 'refused',
        reason: 'otherCommit',
      });
      expect(await tip()).toBe(made);
      expect(text('after.md')).toBe('After');
      expect(disk.existsSync(`${dir}/theirs.md`)).toBe(false);
    });

    it('a commit that is made while the files are written stays', async () => {
      let made = '';
      const checkout: typeof git.checkout = async (options) => {
        made = await commitAfter();
        return git.checkout(options);
      };
      expect(await mergeWith({ git: { ...git, checkout } })).toEqual({
        status: 'refused',
        reason: 'otherCommit',
      });
      expect(await tip()).toBe(made);
      expect((await committed(made))['after.md']).toBe(hex('After'));
    });

    it('text that is saved meanwhile stays', async () => {
      const canChange = async () => {
        write('common.md', 'Edited');
        return true;
      };
      expect(await mergeWith({ canChange })).toEqual({
        status: 'refused',
        reason: 'changedFiles',
        files: ['common.md'],
      });
      expect(await tip()).toBe(commits.mine);
      expect(text('common.md')).toBe('Edited');
    });
  });

  it('writes no marker over a commit that came during the comparison', async () => {
    await diverge(own, other);
    let made = '';
    // The first merge only looks for conflicts, and a second one writes them.
    const merge: typeof git.merge = async (options) => {
      made ||= await commitAfter();
      return git.merge(options);
    };
    expect(await mergeWith({ git: { ...git, merge } })).toEqual({
      status: 'refused',
      reason: 'otherCommit',
    });
    expect(await tip()).toBe(made);
    expect(text(slide('first'))).toBe(own[slide('first')]);
  });

  it.each(['staged', 'saved'])(
    'keeps a file that another program has %s before the app settles it',
    async (how) => {
      await diverge(own, other);
      let isDone = false;
      onChange = async (when, path) => {
        if (isDone || when !== 'after' || path !== `${dir}/${manifest}`) return;
        // The merge has written its marker text to the file.
        isDone = true;
        const promises = disk.promises;
        const index = `${gitdir}/index`;
        const wait = onChange;
        onChange = async (moment, file) => {
          if (moment !== 'after' || file !== index) return;
          onChange = wait;
          await promises.writeFile(`${dir}/${manifest}`, 'By hand');
          if (how === 'staged') await git.add({ ...repo, filepath: manifest });
        };
      };

      const outcome = await pull(true);

      expect(isDone).toBe(true);
      expect(outcome).toMatchObject({
        status: 'conflicts',
        files: expect.arrayContaining([manifest, slide('first')]),
      });
      expect(text(manifest)).toBe('By hand');
      const [row] = await git.statusMatrix({ ...repo, filepaths: [manifest] });
      if (how === 'staged') expect(row[2]).toBe(row[3]);
    },
  );

  it('opens the merge only once its files are settled', async () => {
    await diverge(own, other);
    let settled = '';
    onChange = (when, path) => {
      if (when === 'before' && path === `${gitdir}/MERGE_HEAD`)
        settled = text(manifest);
    };
    await pull(true);
    expect(settled).toBe(other[manifest]);
  });

  it('writes a picture that Git could merge next to a real conflict', async () => {
    const name = 'media/shared.png';
    const program = picture(1).slice();
    programs.add(program);
    await diverge(
      { ...own, [name]: program },
      { ...other, [name]: picture(9) },
    );
    expect(await pull(true)).toMatchObject({ files: [slide('first')] });
    expect(read(name)).toBe(hex(picture(9)));
  });

  it.each(['mine', 'theirs'])(
    'puts no marker in a file that holds no text in %s',
    async (side) => {
      const binary = { 'data.bin': picture(6) };
      const plain = { 'data.bin': 'Text' };
      const own = side === 'mine' ? binary : plain;
      const other = side === 'mine' ? plain : binary;
      await diverge(own, other, { 'data.bin': 'Base' });
      expect(await pull(true)).toMatchObject({ files: ['data.bin'] });
      expect(read('data.bin')).toBe(hex(own['data.bin']));
    },
  );

  it.each(['deleted by the teammate', 'moved from another place'])(
    'names the last copy of a picture that was %s',
    async (how) => {
      const pond = `${near}/pond.png`;
      const isMoved = how.startsWith('moved');
      const place = isMoved ? 'archive.png' : pond;
      await diverge(
        { ...moved, [pond]: picture(8) },
        isMoved ? { ...edited, [place]: picture(8) } : edited,
        { ...twoLessons, [place]: picture(8) },
      );
      await pull(false);
      const { items } = await state();
      expect(items.map(({ removed }) => removed)).toMatchObject([
        { mine: [{ kind: 'file', path: pond }], theirs: [] },
      ]);
      expect(await apply('theirs')).toEqual({ status: 'applied' });
      expect(Object.values(await committed(await tip()))).not.toContain(
        hex(picture(8)),
      );
    },
  );

  it('names a picture that moved between two questions with both of them', async () => {
    const folders = ['a', 'b', 'c', 'd'].map((name) => `course/${name}`);
    const [a, b, c, d] = folders;
    const names = (...slides: string[][]) =>
      lessons(
        ...folders.map((path, i): [string, string[]] => [path, slides[i]]),
      );
    const original: Files = {
      [manifest]: names(['one', 'two'], ['three'], ['four', 'five'], ['six']),
      [`${a}/one.md`]: '# One\n',
      [`${a}/two.md`]: '# Two\n',
      [`${b}/three.md`]: '# Three\n',
      [`${c}/four.md`]: '# Four\n',
      [`${c}/five.md`]: '# Five\n',
      [`${d}/six.md`]: '# Six\n',
      [`${a}/pond.png`]: picture(8),
    };
    // One side moves a slide in each pair of lessons, the other side edits it.
    const own: Files = {
      ...without(original, `${a}/two.md`, `${c}/five.md`),
      [manifest]: names(['one'], ['three', 'two'], ['four'], ['six', 'five']),
      [`${b}/two.md`]: '# Two\n',
      [`${d}/five.md`]: '# Five\n',
    };
    const other: Files = {
      ...without(original, `${a}/pond.png`),
      [manifest]: names(['two', 'one'], ['three'], ['five', 'four'], ['six']),
      [`${a}/two.md`]: '# Two\n\nTheirs\n',
      [`${c}/five.md`]: '# Five\n\nTheirs\n',
      [`${c}/pond.png`]: picture(8),
    };
    await diverge(own, other, original);
    await pull(false);
    const { items } = await state();

    const decisions = items.map(({ id, covers }) => ({
      id,
      choice: covers?.mine.includes(`${a}/pond.png`)
        ? ('theirs' as const)
        : ('mine' as const),
    }));
    expect(decisions.map(({ choice }) => choice).sort()).toEqual([
      'mine',
      'theirs',
    ]);
    const pictures = (side: 'mine' | 'theirs') =>
      items.flatMap(({ removed }) =>
        removed[side].filter(({ kind }) => kind === 'file'),
      );
    expect(pictures('mine')).toMatchObject([{ path: `${a}/pond.png` }]);
    expect(pictures('theirs')).toMatchObject([{ path: `${c}/pond.png` }]);

    expect(await applyReview(project, { commits, decisions, author })).toEqual({
      status: 'applied',
    });
    expect(Object.values(await committed(await tip()))).not.toContain(
      hex(picture(8)),
    );
  });

  it('names a slide and a lesson whose title the answer takes back', async () => {
    const own = retitle(moved, 'slideTitle: one', 'slideTitle: Uno');
    const both = retitle(own, `auName: ${near}`, 'auName: Near');
    await diverge(both, edited, twoLessons);
    await pull(false);
    const { items } = await state();
    const named = items.flatMap(({ removed, replaced }) =>
      [...removed.mine, ...replaced.mine].map(({ title }) => title),
    );
    expect(named).toEqual(['Near', 'Uno']);
  });

  it('names no slide that only got the empty values of a newer app', async () => {
    const own = {
      ...moved,
      [manifest]: String(moved[manifest]).replace(
        /( +)filepath: .*/g,
        '$&\n$1content: ""',
      ),
    };
    await diverge(own, edited, twoLessons);
    await pull(false);
    const { items } = await state();
    expect(items.flatMap(({ replaced }) => replaced.mine)).toEqual([]);
  });

  const retitle = (files: Files, from: string, to: string): Files => ({
    ...files,
    [manifest]: String(files[manifest]).replace(from, to),
  });

  it.each([false, true])(
    'keeps both titles of a slide in Source Control, with other text: %s',
    async (isEdited) => {
      const [one, two] = isEdited ? [own, other] : [base, base];
      await diverge(
        retitle(one, 'slideTitle: first', 'slideTitle: Mine'),
        retitle(two, 'slideTitle: first', 'slideTitle: Theirs'),
      );
      const outcome = await pull(true);
      expect(outcome).toMatchObject({
        status: 'conflicts',
        files: expect.arrayContaining([manifest]),
      });
      expect(text(manifest)).toContain('slideTitle: Mine');
      expect(text(manifest)).toContain('slideTitle: Theirs');
    },
  );

  it('names the settings of a lesson that an answer takes back', async () => {
    const other = retitle(
      edited,
      `dirPath: ${far}`,
      `dirPath: ${far}\n        promptClassId: night`,
    );
    await diverge(moved, other, twoLessons);
    await pull(false);
    const { items } = await state();
    expect(items.flatMap(({ replaced }) => replaced.theirs)).toContainEqual(
      expect.objectContaining({ kind: 'lesson', path: far, change: 'edited' }),
    );
  });

  it('leaves a project that it cannot compare to Source Control', async () => {
    await diverge(own, other);
    const before = onDisk();
    const path = 'core.autocrlf';
    await git.setConfig({ ...repo, path, value: true });

    expect(await pull(false)).toEqual({
      status: 'refused',
      reason: 'cannotReview',
    });
    expect(onDisk()).toEqual(before);
    expect(await hasOpenReview(project)).toBe(false);

    expect(await pull(true)).toEqual({
      status: 'conflicts',
      files: [manifest, slide('first')],
    });
  });
});
