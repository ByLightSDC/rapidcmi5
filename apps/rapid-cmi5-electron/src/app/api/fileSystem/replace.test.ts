import { execFile, type ExecFileException } from 'child_process';
import { build } from 'esbuild';
import fs from 'fs';
import git from 'isomorphic-git';
import os from 'os';
import path from 'path';
import type { ElectronFsHandler } from './fileSystem';

// Each case saves in a process of its own on a real folder. A script that Node
// loads first stands in for the disk: it refuses one call of the file system,
// or kills the process at one. What is on the disk is then read from here.
//
// RC5_REPLACE_FOLDER names the folder to work in, so that the same cases can
// run on another file system, such as a small one or a FAT disk.

const place = process.env.RC5_REPLACE_FOLDER ?? os.tmpdir();
const isWindows = process.platform === 'win32';

/** What Windows lacks or does in another way, as the reason to skip a case there. */
const noPermissions = 'it keeps no permission bits';
const readOnlyIsEperm = 'it answers EPERM for a read-only file';
const noFolderFlush = 'it has no call to flush a folder';
const triesAgain = 'it tries again after these answers';

/** Declares a case, which is skipped on Windows when there is a reason. */
function exceptOnWindows(reason: string | false, declare: () => void) {
  if (isWindows && reason)
    describe.skip(`not on Windows, because ${reason}`, () => {
      declare();
    });
  else declare();
}

/** A step of a save, as the script below names it. */
type Step =
  | 'open'
  | 'write'
  | 'permissions'
  | 'sync'
  | 'read back'
  | 'read source'
  | 'rename'
  | 'link'
  | 'unlink'
  | 'sync folder';

/** What happens at a step. Without a number of times it happens at each one. */
interface Fault {
  step: Step;
  /** A part of the path that the step has to work on. Without one it is any path. */
  of?: string;
  kill?: 'before' | 'half way' | 'after';
  code?: string;
  times?: number;
  /** A file that another program writes just before the step. */
  creates?: string;
  text?: string;
  /** Changes what the disk holds before the step. */
  damages?: boolean;
  /** Another program gives the file this length once the step is done. */
  cutsTo?: number;
  /** The disk answers that the step is done, and does nothing. */
  isIgnored?: boolean;
}

interface Plan {
  faults?: Fault[];
  platform?: NodeJS.Platform;
}

const hook = `
  const fs = require('fs');
  const plan = JSON.parse(process.env.RC5_PLAN);
  if (plan.platform)
    Object.defineProperty(process, 'platform', { value: plan.platform });
  const { promises } = fs;
  const original = { ...promises };
  // Windows reports no signal for a process that kills itself, so the last
  // thing it does is to note that it reached this point.
  const die = () => {
    fs.writeFileSync(process.env.RC5_KILLED, 'killed');
    process.kill(process.pid, 'SIGKILL');
  };
  const isOurs = (file) => String(file).includes('.rc5-tmp-') || String(file).endsWith('.lock');

  async function step(name, file, run, half) {
    const faults = (plan.faults ?? []).filter(
      (fault) => fault.step === name && String(file).includes(fault.of ?? ''),
    );
    for (const fault of faults) {
      if (fault.times === 0) continue;
      if (fault.times) fault.times--;
      if (fault.creates) fs.writeFileSync(fault.creates, fault.text ?? 'of another program');
      if (fault.damages) fs.appendFileSync(file, 'damage');
      if (fault.kill === 'before') die();
      if (fault.kill === 'half way') {
        await half();
        die();
      }
      if (fault.code)
        throw Object.assign(
          new Error(fault.code + ': refused, ' + name + " '" + file + "'"),
          { code: fault.code },
        );
    }
    if (faults.some((fault) => fault.isIgnored)) return;
    const result = await run();
    if (faults.some((fault) => fault.kill === 'after')) die();
    for (const { cutsTo } of faults)
      if (cutsTo !== undefined) fs.truncateSync(file, cutsTo);
    return result;
  }

  promises.open = async (file, flags, mode) => {
    const run = () => original.open(file, flags, mode);
    const isNew = String(flags).startsWith('wx');
    const handle = isNew ? await step('open', file, run) : await run();
    const isFolder = (await handle.stat()).isDirectory();
    const wrap = (method, name, half) => {
      const call = handle[method].bind(handle);
      handle[method] = (...args) =>
        step(name, file, () => call(...args), () => half(call, ...args));
    };
    if (!isFolder) wrap('read', isNew ? 'read back' : 'read source');
    if (!isNew && !isFolder) return handle;
    wrap('sync', isFolder ? 'sync folder' : 'sync');
    wrap('chmod', 'permissions');
    wrap('writeFile', 'write', (call, bytes) =>
      call(bytes.subarray(0, bytes.length / 2)),
    );
    return handle;
  };
  for (const name of ['rename', 'link', 'unlink'])
    promises[name] = (file, ...rest) =>
      isOurs(file)
        ? step(name, file, () => original[name](file, ...rest))
        : original[name](file, ...rest);
`;

/** The app's modules that a save does not use, which need Electron. */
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
  '../userSettings/recentProjects': `export const recentProjectsStore = {};
    export const addRecentProject = () => undefined;
    export const removeRecentProject = () => undefined;`,
};

const source = `
  import { ElectronFsHandler } from './fileSystem';
  import { createGitFs, resolveRoots } from './projectPath';
  import { applyIncoming } from '@rapid-cmi5/react-editor/pull-rules';
  import git from 'isomorphic-git';
  import path from 'path';
  import { replaceFile, replaceWithCopy } from './replace';
  import { removeLeftovers } from './temporaryFiles';

  const limits = [];
  const handler = new ElectronFsHandler(false, (text) => limits.push(text));
  const options = { onDiskLimit: (limit) => limits.push(limit) };
  const actions = {
    write: (target, text) => replaceFile(target, text, options),
    copy: (from, to) => replaceWithCopy(from, to, options),
    clean: (folder) => removeLeftovers(folder),
    handler: (method, ...args) => handler[method](...args),
    commitShown: async (project) =>
      handler.gitCommit(
        project, 'Shown', 'Author', 'author@example.com',
        await handler.readReview(project),
      ),
    incoming: async (dir, project, commit) => {
      const roots = () => resolveRoots(path.join(process.env.RC5_USER_DATA, 'RapidCMI5'));
      return applyIncoming({
        git, dir, gitdir: path.join(dir, '.git'),
        filesOf: () => createGitFs(roots, options.onDiskLimit, { writesHistory: true }),
        readStatus: () => handler.getStatus(project),
        combine: async () => null,
      }, { commit, description: 'Incoming' }, { branch: 'work' });
    },
    reopen: async (project) => {
      await handler.openProject(path.basename(project), async () => true);
      try {
        return {
          changes: await handler.getStatus(project),
          merge: await handler.isInMerge(project),
        };
      } finally {
        handler.closeProject();
      }
    },
  };
  const calls = JSON.parse(process.env.RC5_CALLS);
  Promise.allSettled(calls.map(([name, ...args]) => actions[name](...args)))
    .then((settled) => {
      const errors = settled.map(({ reason }) =>
        reason
          ? { name: reason.name, code: reason.code, message: reason.message }
          : null,
      );
      const results = settled.map(({ value }) => value);
      process.stdout.write(JSON.stringify({ errors, limits, results }));
    });
`;

type Call =
  | ['write', string, unknown]
  | ['copy', string, string]
  | ['clean', string]
  | ['incoming', string, string, string]
  | ['reopen', string]
  | ['commitShown', string]
  | ['handler', keyof ElectronFsHandler, ...unknown[]];

interface Ended {
  signal: string | null;
  results: unknown[];
  errors: ({ name: string; code: string; message: string } | null)[];
  limits: string[];
}

const old = 'old text of the slide';
const next = 'the new and much longer text of the slide';
const isTemporary = (name: string) => name.startsWith('.rc5-tmp-');

let scripts: string;
let folder: string;
let slide: string;
let created: string;

/** Makes the calls at once in a new process, and says how each one ended. */
const run = (calls: Call[], plan: Plan = {}) => {
  const killed = path.join(folder, 'app', 'killed');
  fs.rmSync(killed, { force: true });
  // On Windows a killed process ends with exit code 1, as a failed one does, so
  // it counts as killed only when it noted that it reached its kill point.
  const signalOf = (error: ExecFileException | null) =>
    isWindows && error?.code === 1 && readIfThere(killed) === 'killed'
      ? 'SIGKILL'
      : error?.signal;
  return new Promise<Ended>((resolve, reject) =>
    execFile(
      process.execPath,
      [
        '--require',
        path.join(scripts, 'hook.js'),
        path.join(scripts, 'save.js'),
      ],
      {
        env: {
          ...process.env,
          RC5_PLAN: JSON.stringify(plan),
          RC5_CALLS: JSON.stringify(calls),
          RC5_USER_DATA: path.join(folder, 'app'),
          RC5_KILLED: killed,
        },
      },
      (error, stdout) => {
        const signal = signalOf(error);
        if (signal) resolve({ signal, errors: [], limits: [], results: [] });
        else if (error) reject(error);
        else resolve({ signal: null, ...JSON.parse(stdout) });
      },
    ),
  );
};

const save = (faults: Fault[] = [], target = slide) =>
  run([['write', target, next]], { faults });

const read = (file: string) => fs.readFileSync(file, 'utf8');
const readIfThere = (file: string) => {
  try {
    return read(file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
};
const temporaries = () => fs.readdirSync(folder).filter(isTemporary);
const permissionsOf = (file: string) => fs.statSync(file).mode & 0o777;

/** Fills a small disk for real, and has any other one answer that it is full. */
function fillDisk(): Fault[] {
  const { bavail, bsize } = fs.statfsSync(place);
  const free = bavail * bsize;
  if (free > 64 * 1024 * 1024) return [{ step: 'write', code: 'ENOSPC' }];
  try {
    fs.writeFileSync(path.join(folder, 'filler'), Buffer.alloc(free + 1));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOSPC') return [];
    throw error;
  }
  throw new Error('The small disk took more than it has room for.');
}

beforeAll(async () => {
  scripts = fs.mkdtempSync(path.join(os.tmpdir(), 'rc5-replace-scripts-'));
  fs.writeFileSync(path.join(scripts, 'hook.js'), hook);
  await build({
    stdin: { contents: source, resolveDir: __dirname, loader: 'ts' },
    bundle: true,
    platform: 'node',
    outfile: path.join(scripts, 'save.js'),
    plugins: [
      {
        name: 'replace-electron',
        setup(builder) {
          builder.onResolve({ filter: /.*/ }, ({ path: name }) =>
            name in replaced ? { path: name, namespace: 'replaced' } : null,
          );
          builder.onLoad(
            { filter: /.*/, namespace: 'replaced' },
            ({ path: name }) => ({ contents: replaced[name] }),
          );
        },
      },
    ],
  });
});

afterAll(() => fs.rmSync(scripts, { recursive: true, force: true }));

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(place, 'rc5-replace-'));
  slide = path.join(folder, 'slide.md');
  created = path.join(folder, 'created.md');
  fs.mkdirSync(path.join(folder, 'app', 'RapidCMI5'), { recursive: true });
  fs.writeFileSync(slide, old);
  fs.writeFileSync(path.join(folder, 'sibling.md'), 'sibling');
});

afterEach(() => {
  expect(read(path.join(folder, 'sibling.md'))).toBe('sibling');
  fs.chmodSync(folder, 0o755);
  fs.rmSync(folder, { recursive: true, force: true });
});

describe('a process killed while it saves', () => {
  const points: [Step, NonNullable<Fault['kill']>][] = [
    ['open', 'after'],
    ['write', 'half way'],
    ['write', 'after'],
    ['sync', 'after'],
  ];
  const cases: [string, () => string, string | null, typeof points][] = [
    ['old file', () => slide, old, [...points, ['rename', 'before']]],
    [
      'saved file',
      () => slide,
      next,
      [
        ['rename', 'after'],
        ['sync folder', 'after'],
      ],
    ],
    [
      'folder without the new file',
      () => created,
      null,
      [...points, ['link', 'before']],
    ],
    [
      'whole new file',
      () => created,
      next,
      [
        ['link', 'after'],
        ['unlink', 'after'],
        ['sync folder', 'after'],
      ],
    ],
  ];
  for (const [left, target, text, at] of cases)
    for (const [step, kill] of at)
      exceptOnWindows(step === 'sync folder' && noFolderFlush, () =>
        test(`${kill} ${step} leaves the ${left}, and the next start cleans up`, async () => {
          const { signal } = await save([{ step, kill }], target());
          expect(signal).toBe('SIGKILL');
          expect(readIfThere(target())).toBe(text);

          await run([['clean', folder]]);

          expect(readIfThere(target())).toBe(text);
          expect(temporaries()).toEqual([]);
        }),
      );
});

describe('a save that is refused keeps the old file', () => {
  afterEach(() => {
    expect(read(slide)).toBe(old);
    expect(temporaries()).toEqual([]);
  });

  exceptOnWindows(noPermissions, () =>
    test('in a folder that takes no new files, and names the folder', async () => {
      fs.chmodSync(folder, 0o555);

      const [error] = (await save()).errors;

      expect(error).toMatchObject({ name: 'ReplaceError', code: 'EACCES' });
      expect(error?.message).toContain(
        `The folder "${path.basename(folder)}" does not allow new files`,
      );
      expect(error?.message).not.toContain(place);
    }),
  );

  exceptOnWindows(readOnlyIsEperm, () =>
    test('when the file is marked as read-only', async () => {
      fs.chmodSync(slide, 0o444);

      expect((await save()).errors[0]?.code).toBe('EACCES');
    }),
  );

  test('on a full disk', async () => {
    const { errors } = await save(fillDisk());

    expect(errors[0]?.code).toBe('ENOSPC');
  });

  for (const step of ['open', 'write', 'sync', 'read back', 'rename'] as const)
    test(`when the disk fails at ${step}`, async () => {
      const [error] = (await save([{ step, code: 'EIO' }])).errors;

      expect(error?.message).toBe('Could not write "slide.md" (EIO).');
    });

  test('when the disk returns other bytes than it was given', async () => {
    const [error] = (await save([{ step: 'read back', damages: true }])).errors;

    expect(error?.message).toContain('did not return what was written');
  });

  test('when another program holds the file for more than five seconds', async () => {
    const started = Date.now();

    const [error] = (await save([{ step: 'rename', code: 'EBUSY' }])).errors;

    expect(error?.code).toBe('EBUSY');
    expect(error?.message).toContain(
      'It was not saved, and the file on the disk is as it was. Another program may have it open. Close it there and save again.',
    );
    expect(read(slide)).toBe(old);
    expect(Date.now() - started).toBeGreaterThan(4900);
    expect(Date.now() - started).toBeLessThan(9000);
  }, 15_000);

  test('when it is asked to write something other than text or bytes', async () => {
    const { errors } = await run([['write', slide, { length: 3 }]]);

    expect(errors[0]?.name).toBe('TypeError');
  });
});

test('a link is neither followed nor replaced', async () => {
  const link = path.join(folder, 'link.md');
  fs.symlinkSync(slide, link);

  const { errors } = await save([], link);

  expect(errors[0]?.message).toContain('Something other than a file');
  expect(fs.readlinkSync(link)).toBe(slide);
  expect(read(slide)).toBe(old);
});

describe('a file that another program holds for a moment is saved', () => {
  test('when it is busy twice', async () => {
    const { errors } = await save([
      { step: 'rename', code: 'EBUSY', times: 2 },
    ]);

    expect(errors).toEqual([null]);
    expect(read(slide)).toBe(next);
  });

  for (const code of ['EPERM', 'EACCES'])
    exceptOnWindows(triesAgain, () =>
      test(`when Windows answers ${code} twice, and only there`, async () => {
        const faults: Fault[] = [{ step: 'rename', code, times: 2 }];

        expect((await save(faults)).errors[0]?.code).toBe(code);
        expect(read(slide)).toBe(old);

        const { errors } = await run([['write', slide, next]], {
          faults,
          platform: 'win32',
        });
        expect(errors).toEqual([null]);
        expect(read(slide)).toBe(next);
      }),
    );

  test('and an older save that waits never lands on a newer one', async () => {
    const { errors } = await run(
      [
        ['write', slide, 'older'],
        ['write', slide, 'newer'],
      ],
      { faults: [{ step: 'rename', code: 'EBUSY', times: 1 }] },
    );

    expect(errors).toEqual([null, null]);
    expect(read(slide)).toBe('newer');
  });
});

describe('a new file', () => {
  test('is created with nothing left beside it', async () => {
    expect((await save([], created)).errors).toEqual([null]);
    expect(read(created)).toBe(next);
    expect(temporaries()).toEqual([]);
  });

  for (const code of ['EPERM', 'ENOTSUP', 'EXDEV', 'ENOSYS', 'EISDIR'])
    test(`is created on a disk that answers a hard link with ${code}`, async () => {
      const { errors } = await save([{ step: 'link', code }], created);

      expect(errors).toEqual([null]);
      expect(read(created)).toBe(next);
      expect(temporaries()).toEqual([]);
    });

  for (const [disk, code] of [
    ['with hard links', undefined],
    ['without hard links', 'EPERM'],
  ])
    test(`never replaces one that was created meanwhile, on a disk ${disk}`, async () => {
      const { errors } = await save(
        [{ step: 'link', creates: created, code }],
        created,
      );

      expect(errors[0]?.code).toBe('EEXIST');
      expect(errors[0]?.message).toContain('created at the same moment');
      expect(read(created)).toBe('of another program');
      expect(temporaries()).toEqual([]);
    });

  test('is created once when two saves ask for it at once', async () => {
    const { errors } = await run([
      ['write', created, 'first'],
      ['write', created, 'second'],
    ]);

    expect(errors).toEqual([null, expect.objectContaining({ code: 'EEXIST' })]);
    expect(read(created)).toBe('first');
  });

  test('is saved although its temporary file cannot be removed', async () => {
    const { errors } = await save([{ step: 'unlink', code: 'EIO' }], created);

    expect(errors).toEqual([null]);
    expect(read(created)).toBe(next);
  });

  for (const name of ['n'.repeat(252) + '.md', 'ü'.repeat(126) + '.md'])
    test(`can have a name of 255 bytes: ${name}`, async () => {
      const target = path.join(folder, name);
      expect(Buffer.byteLength(name)).toBe(255);

      expect((await save([], target)).errors).toEqual([null]);
      expect(read(target)).toBe(next);
    });
});

describe('a disk that lacks something', () => {
  for (const step of ['sync', 'sync folder'] as const)
    exceptOnWindows(step === 'sync folder' && noFolderFlush, () =>
      test(`saves without ${step} and says so`, async () => {
        const { errors, limits } = await save([{ step, code: 'EINVAL' }]);

        expect({ errors, limits }).toEqual({
          errors: [null],
          limits: ['flush'],
        });
        expect(read(slide)).toBe(next);
      }),
    );

  for (const [how, fault] of [
    ['refuses', { code: 'EPERM' }],
    ['ignores', { isIgnored: true }],
  ] as const)
    exceptOnWindows(noPermissions, () =>
      test(`saves on a disk that ${how} permissions, and says so`, async () => {
        // The system takes some of these away from a file that is created.
        fs.chmodSync(slide, 0o777);

        const { errors, limits } = await save([
          { step: 'permissions', ...fault },
        ]);

        expect({ errors, limits }).toEqual({
          errors: [null],
          limits: ['permissions'],
        });
        expect(read(slide)).toBe(next);
      }),
    );
});

describe('a file that only its owner can read', () => {
  for (const at of ['write', 'sync'] as const)
    exceptOnWindows(noPermissions, () =>
      test(`is private in its temporary file too, right after ${at}`, async () => {
        fs.chmodSync(slide, 0o600);

        const { signal } = await save([{ step: at, kill: 'after' }]);

        expect(signal).toBe('SIGKILL');
        const [temporary] = temporaries();
        expect(read(path.join(folder, temporary))).toBe(next);
        expect(permissionsOf(path.join(folder, temporary))).toBe(0o600);
      }),
    );

  exceptOnWindows(noPermissions, () =>
    test('is saved when it can be written but not read', async () => {
      fs.chmodSync(slide, 0o200);

      expect(await save()).toMatchObject({ errors: [null], limits: [] });

      expect(permissionsOf(slide)).toBe(0o200);
      fs.chmodSync(slide, 0o600);
      expect(read(slide)).toBe(next);
    }),
  );
});

for (const permissions of [0o600, 0o755, 0o777])
  exceptOnWindows(noPermissions, () =>
    test(`a saved file keeps its permissions, ${permissions.toString(8)}`, async () => {
      fs.chmodSync(slide, permissions);

      expect(await save()).toMatchObject({ errors: [null], limits: [] });
      expect(permissionsOf(slide)).toBe(permissions);
    }),
  );

describe('a copy', () => {
  const media = Buffer.alloc(300_000, 'media');
  let from: string;
  beforeEach(() => {
    from = path.join(folder, 'from.mp4');
    fs.writeFileSync(from, media);
  });

  test('replaces a file with the same bytes', async () => {
    expect((await run([['copy', from, slide]])).errors).toEqual([null]);
    expect(fs.readFileSync(slide).equals(media)).toBe(true);
  });

  test('that the disk returns changed leaves the old file', async () => {
    const { errors } = await run([['copy', from, slide]], {
      faults: [{ step: 'read back', damages: true }],
    });

    expect(errors[0]?.message).toContain('did not return what was written');
    expect(read(slide)).toBe(old);
    expect(temporaries()).toEqual([]);
  });

  for (const [change, cutsTo] of [
    ['shorter', 65_536],
    ['longer', 400_000],
  ] as const)
    test(`of a file that gets ${change} meanwhile leaves the old file`, async () => {
      const { errors } = await run([['copy', from, slide]], {
        faults: [{ step: 'read source', of: 'from.mp4', times: 1, cutsTo }],
      });

      expect(fs.statSync(from).size).toBe(cutsTo);
      expect(errors[0]?.message).toBe(
        'Could not write "slide.md". The file to copy was changed at the same moment, so nothing was copied. Copy it again.',
      );
      expect(read(slide)).toBe(old);
      expect(temporaries()).toEqual([]);
    });

  test('that is killed half way leaves the old file', async () => {
    const { signal } = await run([['copy', from, slide]], {
      faults: [{ step: 'write', kill: 'half way' }],
    });

    expect(signal).toBe('SIGKILL');
    expect(read(slide)).toBe(old);
  });
});

describe('cleaning up', () => {
  let left: string;
  beforeEach(async () => {
    await save([{ step: 'sync', kill: 'after' }]);
    left = path.join(folder, temporaries()[0]);
  });

  test('removes what a killed save left, in the folders of the project too', async () => {
    const lesson = path.join(folder, 'lesson');
    fs.mkdirSync(lesson);
    await save([{ step: 'sync', kill: 'after' }], path.join(lesson, 'a.md'));
    expect(fs.readdirSync(lesson)).toHaveLength(1);

    await run([['clean', folder]]);

    expect(temporaries()).toEqual([]);
    expect(fs.readdirSync(lesson)).toEqual([]);
  });

  const others: [string, () => string][] = [
    [
      'a draft of the author with a similar name',
      () => path.join(folder, '.rc5-tmp-notes-0123456789abcdef'),
    ],
    [
      'a file with a name of the same form',
      () => path.join(folder, `.rc5-tmp-notes-${'0123456789abcdef'.repeat(2)}`),
    ],
    [
      'a copy of one in another folder',
      () => {
        fs.mkdirSync(path.join(folder, 'copy'));
        return path.join(folder, 'copy', path.basename(left));
      },
    ],
  ];
  for (const [what, place] of others)
    test(`keeps ${what}`, async () => {
      const file = place();
      fs.writeFileSync(file, 'text');
      fs.utimesSync(file, 1, 1);

      await run([['clean', folder]]);

      expect(read(file)).toBe('text');
    });

  test('keeps one that the author has changed since', async () => {
    const later = new Date(Date.now() + 11 * 60_000);
    fs.utimesSync(left, later, later);

    await run([['clean', folder]]);

    expect(read(left)).toBe(next);
  });

  test('keeps a folder with the name of one, and does not follow a link', async () => {
    fs.rmSync(left);
    fs.mkdirSync(left);
    const outside = fs.mkdtempSync(path.join(place, 'rc5-outside-'));
    try {
      const target = path.join(outside, 'a.md');
      await save([{ step: 'sync', kill: 'after' }], target);
      fs.symlinkSync(outside, path.join(folder, 'folder-link'));

      await run([['clean', folder]]);

      expect(fs.statSync(left).isDirectory()).toBe(true);
      expect(fs.readdirSync(outside)).toHaveLength(1);
    } finally {
      fs.rmSync(outside, { recursive: true });
    }
  });
});

describe('the project files of the app', () => {
  const author = { name: 'Author', email: 'author@example.com' };
  const project = '/localFileSystem/course-project';
  let dir: string;
  let file: string;

  const call = (method: keyof ElectronFsHandler, ...args: unknown[]): Call => [
    'handler',
    method,
    ...args,
  ];
  const commit = call(
    'gitCommit',
    project,
    'Second',
    author.name,
    author.email,
  );
  const save = call(
    'gitCommit',
    project,
    'Save',
    author.name,
    author.email,
    'save',
  );
  const stage = call('gitAdd', project, 'course/slide.md');
  const gitFiles = (of = '') =>
    fs
      .readdirSync(path.join(dir, '.git', of), { recursive: true })
      .map((name) => path.basename(String(name)))
      .filter(isTemporary);

  const stash = (op: string) => call('gitStash', project, op);
  const checkout = call('gitCheckout', project, 'other');
  /** Git records who makes a stash. */
  async function nameAuthor() {
    for (const [key, value] of Object.entries(author))
      await git.setConfig({ fs, dir, path: `user.${key}`, value });
  }

  /** What Git itself finds wrong with the project, or nothing. */
  const damage = () =>
    new Promise<string>((resolve) =>
      execFile('git', ['fsck', '--full', '--strict'], { cwd: dir }, (error) =>
        resolve(error?.message ?? ''),
      ),
    );

  beforeEach(async () => {
    dir = path.join(folder, 'app', 'RapidCMI5', project);
    file = path.join(dir, 'course', 'slide.md');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, old);
    await git.init({ fs, dir, defaultBranch: 'work' });
    await git.add({ fs, dir, filepath: 'course/slide.md' });
    await git.commit({ fs, dir, message: 'First', author });
    fs.writeFileSync(file, next);
  });

  for (const [name, method, args] of [
    ['a save', 'writeFile', [`${project}/course/slide.md`, 'x'.repeat(99)]],
    [
      'a copy',
      'copyFile',
      [`${project}/.git/config`, `${project}/course/slide.md`],
    ],
  ] as const)
    test(`${name} that is killed half way leaves the old file`, async () => {
      const { signal } = await run([call(method, ...args)], {
        faults: [{ step: 'write', kill: 'half way' }],
      });

      expect(signal).toBe('SIGKILL');
      expect(read(file)).toBe(next);
    });

  async function checkInterruptedLock(
    change: Call,
    of: string,
    kill: Fault['kill'],
  ) {
    const isUnfinished = of.endsWith('.lock') && kill !== 'after';
    const names: string[] = [];
    // Staging takes the lock before it starts writing objects.
    if (change === stage && (isUnfinished || of === 'objects'))
      names.push('index.lock');
    // A commit holds HEAD, like Git does, for as long as it writes the branch.
    if (change === commit && of.endsWith('.lock')) names.push('HEAD.lock');
    if (change === commit && isUnfinished) names.push(`refs/heads/${of}`);
    for (const lock of names.map((name) => path.join(dir, '.git', name))) {
      const bytes = fs.readFileSync(lock);
      const name = path.relative(dir, lock).split(path.sep).join('/');
      const { message } = (await run([change])).errors[0] ?? {};
      expect(message).toContain(`an interrupted save left its lock, ${name}.`);
      expect(message).toContain('Wait for Git to finish and try again.');
      expect(message).not.toMatch(/delet|remov|reset/i);
      expect(fs.readFileSync(lock)).toEqual(bytes);
      // The author has checked that no other program uses Git here.
      fs.unlinkSync(lock);
    }
  }

  describe('Applying the decisions of a pull', () => {
    const note = 'rapid-review.json';
    const inCourse = (name: string) => path.join(dir, 'course', name);
    const texts = () =>
      Object.fromEntries(
        fs
          .readdirSync(path.join(dir, 'course'))
          .filter((name) => !isTemporary(name))
          .map((name) => [name, read(inCourse(name))]),
      );
    const own = { 'slide.md': 'mine', 'gone.md': 'gone' };
    const joined = { 'slide.md': 'theirs', 'new.md': 'new' };
    let commits: { base: string; mine: string; theirs: string };
    let decisions: object[];
    const tip = () => git.resolveRef({ fs, dir, ref: 'HEAD' });
    const apply = () =>
      call(
        'applyReview',
        project,
        commits,
        decisions,
        author.name,
        author.email,
      );
    const state = async () =>
      (await run([call('readPullReview', project, [])])).results[0];
    /** The author has checked that no other program uses Git here. */
    const removeLocks = () => {
      for (const name of ['index.lock', 'HEAD.lock', 'refs/heads/work.lock'])
        fs.rmSync(path.join(dir, '.git', name), { force: true });
    };

    beforeEach(async () => {
      const save = async (files: Record<string, string | null>) => {
        for (const [name, text] of Object.entries(files)) {
          const filepath = `course/${name}`;
          if (text === null) {
            fs.unlinkSync(inCourse(name));
            await git.remove({ fs, dir, filepath });
          } else {
            fs.writeFileSync(inCourse(name), text);
            await git.add({ fs, dir, filepath });
          }
        }
        return git.commit({ fs, dir, message: 'Side', author });
      };
      const base = await save({ 'slide.md': 'base', 'gone.md': 'gone' });
      await git.branch({ fs, dir, ref: 'incoming', checkout: true });
      const theirs = await save({ ...joined, 'gone.md': null });
      await git.checkout({ fs, dir, ref: 'work' });
      commits = { base, mine: await save({ 'slide.md': 'mine' }), theirs };
      fs.writeFileSync(
        path.join(dir, '.git', note),
        JSON.stringify({
          version: 1,
          branch: 'work',
          commits,
          description: 'work',
        }),
      );
      const found = (await state()) as { items: { id: string }[] };
      decisions = found.items.map(({ id }) => ({ id, choice: 'theirs' }));
    });

    const expectApplied = async () => {
      expect(texts()).toEqual(joined);
      const { commit } = await git.readCommit({ fs, dir, oid: await tip() });
      expect(commit.parent).toEqual([commits.mine, commits.theirs]);
      expect(await state()).toEqual({ status: 'none' });
      const [rows] = (await run([call('getStatus', project)])).results;
      expect(rows).toEqual([
        ['course/new.md', 1, 1, 1],
        ['course/slide.md', 1, 1, 1],
      ]);
      expect(await damage()).toBe('');
    };

    test('ends in the checked files and one commit', async () => {
      const { errors, results } = await run([apply()]);
      expect(errors).toEqual([null]);
      expect(results).toEqual([{ status: 'applied' }]);
      await expectApplied();
    });

    test('refuses decisions that it does not understand', async () => {
      decisions = [{ id: 'one', choice: 'all' }];
      expect((await run([apply()])).errors[0]?.name).toBe('TypeError');
      expect(texts()).toEqual(own);
    });

    test('refuses commits that it does not understand', async () => {
      commits = { ...commits, base: 'work' };
      expect((await run([apply()])).errors[0]?.name).toBe('TypeError');
      expect(texts()).toEqual(own);
    });

    test.each(['HEAD.lock', 'index.lock', 'refs/heads/work.lock'])(
      'writes nothing while another program holds %s',
      async (name) => {
        const lock = path.join(dir, '.git', name);
        fs.writeFileSync(lock, '');
        const { message } = (await run([apply()])).errors[0] ?? {};
        expect(message).toContain(name);
        expect(texts()).toEqual(own);
        expect(await state()).toMatchObject({ status: 'open' });
        expect(fs.existsSync(lock)).toBe(true);
      },
    );

    /** Another program writes a file right before the app writes the new slide. */
    const applyBeside = async (creates: string, text: string) => {
      const step = { step: 'open', of: 'new.md', times: 1 } as const;
      return (await run([apply()], { faults: [{ ...step, creates, text }] }))
        .results[0];
    };

    test('stops at a file that another program edits meanwhile', async () => {
      expect(await applyBeside(inCourse('slide.md'), 'by hand')).toEqual({
        status: 'halfway',
        files: ['course/slide.md'],
      });
      expect(await tip()).toBe(commits.mine);
      expect((await run([call('putBackReview', project)])).results).toEqual([
        ['course/slide.md'],
      ]);
      expect(texts()).toEqual({ ...own, 'slide.md': 'by hand' });
    });

    test('does not write over a commit that another program makes meanwhile', async () => {
      const branch = path.join(dir, '.git', 'refs', 'heads', 'work');
      const { mine } = commits;
      const other = await git.commit({
        fs,
        dir,
        message: 'Other',
        author,
        noUpdateBranch: true,
      });
      expect(await applyBeside(branch, `${other}\n`)).toEqual({
        status: 'halfway',
        commit: { status: 'refused', reason: 'otherCommit' },
      });
      expect(await tip()).toBe(other);
      expect(other).not.toBe(mine);
      expect(await state()).toEqual({
        status: 'outdated',
        isHalfway: true,
        commits,
      });
      expect((await run([call('putBackReview', project)])).results).toEqual([
        [],
      ]);
      expect(texts()).toEqual(own);
      expect(await state()).toEqual({ status: 'none' });
    });

    const kills: [string, Fault][] = [
      ['before the note', { step: 'open', of: note, kill: 'before' }],
      ['after the note', { step: 'rename', of: note, kill: 'after' }],
      ['in a file', { step: 'write', of: 'slide.md', kill: 'half way' }],
      ['after a file', { step: 'rename', of: 'slide.md', kill: 'after' }],
      ['in a new file', { step: 'write', of: 'new.md', kill: 'half way' }],
      ['before the branch', { step: 'open', of: 'work.lock', kill: 'before' }],
      ['after the branch', { step: 'rename', of: 'work.lock', kill: 'after' }],
      ['after the index', { step: 'rename', of: 'index.lock', kill: 'after' }],
    ];
    test.each(kills)(
      'killed %s goes on to the same end, or goes back',
      async (name, fault) => {
        const kill = async () => {
          const { signal } = await run([apply()], { faults: [fault] });
          expect(signal).toBe('SIGKILL');
          removeLocks();
        };
        await kill();
        const isCommitted = ['after the branch', 'after the index'].includes(
          name,
        );
        expect(await state()).toMatchObject({
          status: name === 'before the note' ? 'open' : 'halfway',
          isCommitted,
        });
        if (!isCommitted) {
          const back = await run([call('putBackReview', project)]);
          expect(back.errors).toEqual([null]);
          expect(back.results).toEqual([[]]);
          expect(texts()).toEqual(own);
          expect(await tip()).toBe(commits.mine);
          await kill();
        }
        expect((await run([apply()])).results).toEqual([{ status: 'applied' }]);
        await expectApplied();
      },
      30_000,
    );
  });

  async function interruptedPull(conflict: boolean) {
    const repo = { fs, dir };
    const filepath = 'course/slide.md';
    const save = async (text: string) => {
      fs.writeFileSync(file, text);
      await git.add({ ...repo, filepath });
      return git.commit({ ...repo, message: text, author });
    };
    await nameAuthor();
    await git.branch({ ...repo, ref: 'incoming', checkout: true });
    const incoming = await save('remote revision');
    await git.checkout({ ...repo, ref: 'work' });
    const head = () => git.resolveRef({ ...repo, ref: 'HEAD' });
    const local = conflict ? await save(next) : await head();
    const pull: Call = ['incoming', dir, project, incoming];
    const of = conflict ? '.rc5-tmp-MERGE_HEAD-' : 'work.lock';
    const result = await run([pull], {
      faults: [{ step: 'open', of, kill: 'before' }],
    });
    expect(result.signal).toBe('SIGKILL');
    const opened = await run([['reopen', project]]);
    expect(opened.errors).toEqual([null]);
    expect(opened.results).toEqual([
      {
        merge: false,
        changes: [[filepath, 1, 2, conflict ? 3 : 2]],
      },
    ]);
    expect(await head()).toBe(local);
    const stored = await git.readBlob({ ...repo, oid: local, filepath });
    expect(Buffer.from(stored.blob).toString()).toBe(conflict ? next : old);
    const work = read(file);
    const retry = await run([pull]);
    expect(retry.results).toEqual([
      {
        status: 'refused',
        reason: 'changedFiles',
        files: [filepath],
      },
    ]);
    expect(await head()).toBe(local);
    expect(read(file)).toBe(work);
    return work;
  }

  test('a pull killed after checkout reopens with the remote files and the local commit', async () => {
    expect(await interruptedPull(false)).toBe('remote revision');
  });

  test('a pull killed before MERGE_HEAD reopens with both texts as uncommitted changes', async () => {
    const work = await interruptedPull(true);
    expect(work).toContain('<<<<<<<');
    expect(work).toContain(next);
    expect(work).toContain('remote revision');
  });

  const gitPoints: [string, Call, string][] = [
    ['an object', stage, 'objects'],
    ['the index', stage, 'index.lock'],
    ['the tree and the commit', commit, 'objects'],
    ['the branch', commit, 'work.lock'],
  ];
  for (const [written, change, of] of gitPoints)
    for (const [step, kill] of [
      ['write', 'half way'],
      ['rename', 'before'],
      ['rename', 'after'],
    ] as const)
      test(`Git killed ${kill} ${step} of ${written} leaves a whole repository`, async () => {
        if (change === commit) await run([stage]);

        const { signal } = await run([change], {
          faults: [{ step, kill, of }],
        });
        expect(signal).toBe('SIGKILL');

        // Git takes every file in this folder for a branch or a tag, and only
        // newer versions of Git report one with another name as damage.
        expect(gitFiles('refs')).toEqual([]);
        expect(await damage()).toBe('');
        const again = await run([
          ['clean', dir],
          call('getStatus', project),
          call('gitLog', project),
        ]);
        expect(again.errors).toEqual([null, null, null]);
        expect(gitFiles()).toEqual([]);
        await checkInterruptedLock(change, of, kill);
        expect((await run([stage])).errors).toEqual([null]);
        expect((await run([commit])).errors).toEqual([null]);
        expect(await damage()).toBe('');
      });

  // The index follows only after the branch, so a kill between the two leaves
  // the new file out of it. A later commit must not take that for a deletion.
  test.each<[string, string, Fault['kill'], string[]]>([
    ['before the branch moves', 'work.lock', 'before', []],
    ['once the branch has moved', 'work.lock', 'after', ['new.md']],
    ['before the index is replaced', 'index.lock', 'before', ['new.md']],
    ['once the index is replaced', 'index.lock', 'after', ['new.md']],
  ])(
    'a commit from Changes that is killed %s loses no text',
    async (_name, of, kill, committed) => {
      const added = path.join(dir, 'new.md');
      fs.writeFileSync(added, 'new');
      const repo = { fs, dir };
      const isMade = committed.length > 0;
      const isStaged = of === 'index.lock' && kill === 'after';

      const { signal } = await run([['commitShown', project]], {
        faults: [{ step: 'rename', of, kill }],
      });

      expect(signal).toBe('SIGKILL');
      expect(await damage()).toBe('');
      expect(read(added)).toBe('new');
      expect(read(file)).toBe(next);
      const filesIn = () => git.listFiles({ ...repo, ref: 'HEAD' });
      expect(await filesIn()).toEqual(['course/slide.md', ...committed]);

      // The author opens the project, checks that nothing else uses Git here
      // and removes the locks that the app names.
      expect((await run([['reopen', project]])).errors).toEqual([null]);
      for (const name of ['HEAD.lock', 'refs/heads/work.lock', 'index.lock'])
        fs.rmSync(path.join(dir, '.git', name), { force: true });
      fs.writeFileSync(file, 'edited after the app was opened again');
      expect((await run([stage])).errors).toEqual([null]);
      const [saved] = (await run([save])).results;

      if (isMade && !isStaged) {
        // The commit that was killed left the new file out of the index. The
        // app did not stage it as deleted, so the save names it and keeps it.
        expect(saved).toMatchObject({
          status: 'committed',
          leftOut: ['new.md'],
        });
        expect(await filesIn()).toEqual(['course/slide.md', ...committed]);
        expect((await run([call('gitAdd', project, 'new.md')])).errors).toEqual(
          [null],
        );
        const [again] = (await run([save])).results;
        expect(again).toMatchObject({ status: 'committed' });
        expect(again).not.toHaveProperty('leftOut');
      } else expect(saved).toMatchObject({ status: 'committed' });
      expect(await filesIn()).toEqual(['course/slide.md', ...committed]);
      expect(await damage()).toBe('');
    },
  );

  test.each<[string, NodeJS.Platform | undefined]>([
    ['EBUSY', undefined],
    ['EPERM', undefined],
    ['EACCES', 'win32'],
  ])(
    'staging reports a busy index (%s) and leaves it whole',
    async (code, platform) => {
      const index = path.join(dir, '.git', 'index');
      const before = fs.readFileSync(index);
      const started = Date.now();

      const [error] = (
        await run([stage], {
          faults: [{ step: 'rename', code, of: 'index.lock' }],
          platform,
        })
      ).errors;

      expect(error?.message).toMatch(/Git.*list of changes.*another program/i);
      expect(error?.message).not.toContain('not saved');
      expect(Date.now() - started).toBeLessThan(7500);
      expect(fs.readFileSync(index).equals(before)).toBe(true);
    },
    15_000,
  );

  test('a checkout names the folder that takes no lock for the index', async () => {
    await git.branch({ fs, dir, ref: 'other' });
    await git.add({ fs, dir, filepath: 'course/slide.md' });
    await git.commit({ fs, dir, message: 'Second', author });

    const [error] = (
      await run([checkout], {
        faults: [{ step: 'open', code: 'EACCES', of: 'index.lock' }],
        platform: 'win32',
      })
    ).errors;

    expect(error?.message).toContain(
      'The folder ".git" does not allow new files',
    );
  });

  exceptOnWindows(noPermissions, () =>
    test('a folder that takes no new files is named, without a path of the computer', async () => {
      const heads = path.join(dir, '.git', 'refs', 'heads');
      fs.chmodSync(path.dirname(file), 0o555);
      fs.chmodSync(heads, 0o555);

      const { errors } = await run([
        call('writeFile', `${project}/course/slide.md`, 'x'),
        commit,
      ]);
      fs.chmodSync(path.dirname(file), 0o755);
      fs.chmodSync(heads, 0o755);

      const advice = (name: string) =>
        `The folder "${name}" does not allow new files, and saving needs to create one there. Allow this for your account and save again.`;
      expect(errors.map((error) => error?.message)).toEqual([
        `Could not write course/slide.md (EACCES). ${advice('course')}`,
        `Could not write "work" (EACCES). ${advice('heads')}`,
      ]);
    }),
  );

  describe('a flush of the slide that fails', () => {
    const faults: Fault[] = [{ step: 'sync', code: 'EIO', of: 'slide.md' }];

    test('is not asked for by a checkout, which writes what the history holds', async () => {
      await git.branch({ fs, dir, ref: 'other' });
      expect((await run([stage])).errors).toEqual([null]);
      expect((await run([commit])).errors).toEqual([null]);

      expect((await run([checkout], { faults })).errors).toEqual([null]);

      expect(read(file)).toBe(old);
    });

    test('fails taking back a stash, which can be the only copy', async () => {
      await nameAuthor();
      expect((await run([stash('push')])).errors).toEqual([null]);
      expect(read(file)).toBe(old);

      const { errors } = await run([stash('pop')], { faults });

      expect(errors[0]?.message).toContain('"slide.md" (EIO)');
      expect(read(file)).toBe(old);
      // Git keeps the stash until its files are written.
      expect((await run([stash('pop')])).errors).toEqual([null]);
      expect(read(file)).toBe(next);
    });
  });

  describe('a file that Git removes to write it again', () => {
    /** Commits a change on a second branch, and goes back to the first. */
    async function branchWith(change: () => void) {
      fs.writeFileSync(file, old);
      await git.branch({ fs, dir, ref: 'other', checkout: true });
      change();
      await git.add({ fs, dir, filepath: ['course/slide.md'] });
      await git.commit({ fs, dir, message: 'Other', author });
      fs.rmSync(file);
      await git.checkout({ fs, dir, ref: 'work', force: true });
      expect(read(file)).toBe(old);
    }

    const cases: [string, Call, () => Promise<void>, () => void][] = [
      [
        'a checkout that makes it executable',
        checkout,
        () =>
          branchWith(() => {
            fs.writeFileSync(file, next);
            fs.chmodSync(file, 0o755);
          }),
        () => {
          expect(read(file)).toBe(next);
          expect(permissionsOf(file) & 0o100).toBe(0o100);
        },
      ],
      [
        'a checkout that makes it a link',
        checkout,
        () =>
          branchWith(() => {
            fs.rmSync(file);
            fs.symlinkSync('other.md', file);
          }),
        () => expect(fs.readlinkSync(file)).toBe('other.md'),
      ],
      [
        'a stash that is taken back',
        stash('pop'),
        async () => {
          await nameAuthor();
          expect((await run([stash('push')])).errors).toEqual([null]);
          expect(read(file)).toBe(old);
        },
        () => expect(read(file)).toBe(next),
      ],
    ];
    for (const [name, change, prepare, isDone] of cases) {
      exceptOnWindows(name.includes('executable') && noPermissions, () =>
        test(`is there when ${name} is killed before the new one is`, async () => {
          await prepare();

          const { signal } = await run([change], {
            faults: [{ step: 'rename', kill: 'before', of: 'slide.md' }],
          });

          expect(signal).toBe('SIGKILL');
          expect(read(file)).toBe(old);
        }),
      );

      exceptOnWindows(name.includes('executable') && noPermissions, () =>
        test(`is there when the disk refuses ${name}, which works the next time`, async () => {
          await prepare();

          const { errors } = await run([change], {
            faults: [{ step: 'rename', code: 'EXDEV', of: 'slide.md' }],
          });

          expect(errors[0]).not.toBeNull();
          expect(read(file)).toBe(old);
          expect(fs.readdirSync(path.dirname(file))).toEqual(['slide.md']);
          expect((await run([change])).errors).toEqual([null]);
          isDone();
        }),
      );
    }

    test('is removed when the commit does not hold it', async () => {
      await branchWith(() => undefined);
      const extra = path.join(dir, 'course', 'extra.md');
      fs.writeFileSync(extra, 'extra');
      await git.add({ fs, dir, filepath: 'course/extra.md' });
      await git.commit({ fs, dir, message: 'Extra', author });

      expect((await run([checkout])).errors).toEqual([null]);

      expect(fs.existsSync(extra)).toBe(false);
      expect(read(file)).toBe(old);
    });

    test('is removed when the stash has deleted it', async () => {
      await nameAuthor();
      fs.rmSync(file);
      expect((await run([stash('push')])).errors).toEqual([null]);
      expect(read(file)).toBe(old);

      expect((await run([stash('pop')])).errors).toEqual([null]);

      expect(fs.existsSync(file)).toBe(false);
    });
  });

  describe('a file of the author that Git would write over', () => {
    beforeEach(async () => {
      await git.branch({ fs, dir, ref: 'other', checkout: true });
      await git.add({ fs, dir, filepath: 'course/slide.md' });
      fs.writeFileSync(path.join(dir, 'course', 'added.md'), 'added');
      await git.add({ fs, dir, filepath: 'course/added.md' });
      await git.commit({ fs, dir, message: 'Other', author });
      await git.checkout({ fs, dir, ref: 'work' });
      expect(read(file)).toBe(old);
    });

    exceptOnWindows(readOnlyIsEperm, () =>
      test('stays when it is marked as read-only', async () => {
        fs.chmodSync(file, 0o444);

        const [error] = (await run([checkout])).errors;

        expect(error?.message).toContain('"slide.md" (EACCES)');
        expect(read(file)).toBe(old);
      }),
    );

    for (const [disk, code] of [
      ['with hard links', undefined],
      ['without hard links', 'EPERM'],
    ])
      test(`stays when it was created meanwhile, on a disk ${disk}`, async () => {
        const added = path.join(dir, 'course', 'added.md');

        // Git tries a second time, and finds the file there from the start.
        const [error] = (
          await run([checkout], {
            faults: [
              {
                step: 'link',
                of: 'added.md',
                times: 1,
                creates: added,
                code,
              },
            ],
          })
        ).errors;

        expect(error?.message).toContain('created at the same moment');
        expect(read(added)).toBe('of another program');
      });
  });

  test('a branch is made in a folder that is not there yet', async () => {
    const oid = await git.resolveRef({ fs, dir, ref: 'HEAD' });

    const { errors } = await run([
      call('gitWriteRef', project, 'lessons/made', oid),
    ]);

    expect(errors).toEqual([null]);
    expect(await git.resolveRef({ fs, dir, ref: 'lessons/made' })).toBe(oid);
    expect(gitFiles()).toEqual([]);
  });

  test('a branch that another program created meanwhile stays', async () => {
    const branch = path.join(dir, '.git', 'refs', 'heads', 'made');
    const oid = await git.resolveRef({ fs, dir, ref: 'HEAD' });

    const [error] = (
      await run([call('gitWriteRef', project, 'made', oid)], {
        faults: [{ step: 'link', of: 'made.lock', times: 1, creates: branch }],
      })
    ).errors;

    expect(error?.code).toBe('EEXIST');
    expect(read(branch)).toBe('of another program');
  });

  test('an object that is marked as read-only does not stop two equal files from being staged', async () => {
    const twin = path.join(dir, 'course', 'twin.md');
    fs.writeFileSync(twin, next);

    const { errors } = await run([
      stage,
      call('gitAdd', project, 'course/twin.md'),
    ]);

    expect(errors).toEqual([null, null]);
    expect(await damage()).toBe('');
  });

  test('a disk that cannot flush is reported once', async () => {
    const save = call('writeFile', `${project}/course/slide.md`, 'x');

    const { errors, limits } = await run([save, stage, commit], {
      faults: [
        { step: 'sync', code: 'EINVAL' },
        { step: 'sync folder', code: 'EINVAL' },
      ],
    });

    expect(errors).toEqual([null, null, null]);
    expect(limits).toEqual([
      expect.stringContaining('cannot confirm that they are stored'),
    ]);
  });
});
