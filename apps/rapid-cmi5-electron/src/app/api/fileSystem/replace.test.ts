import { execFile } from 'child_process';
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

/** A step of a save, as the script below names it. */
type Step =
  | 'open'
  | 'write'
  | 'permissions'
  | 'sync'
  | 'read back'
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
  /** A file that another program creates just before the step. */
  creates?: string;
  /** Changes what the disk holds before the step. */
  damages?: boolean;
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
  const die = () => process.kill(process.pid, 'SIGKILL');
  const isOurs = (file) => String(file).includes('.rc5-tmp-');

  async function step(name, file, run, half) {
    const faults = (plan.faults ?? []).filter(
      (fault) => fault.step === name && String(file).includes(fault.of ?? ''),
    );
    for (const fault of faults) {
      if (fault.times === 0) continue;
      if (fault.times) fault.times--;
      if (fault.creates) fs.writeFileSync(fault.creates, 'of another program');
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
    const result = await run();
    if (faults.some((fault) => fault.kill === 'after')) die();
    return result;
  }

  promises.open = async (file, flags, mode) => {
    const run = () => original.open(file, flags, mode);
    const isNew = flags === 'wx';
    const handle = isNew
      ? await step('open', file, run)
      : isOurs(file)
        ? await step('read back', file, run)
        : await run();
    const isFolder = (await handle.stat()).isDirectory();
    if (!isNew && !isFolder) return handle;
    const wrap = (method, name, half) => {
      const call = handle[method].bind(handle);
      handle[method] = (...args) =>
        step(name, file, () => call(...args), () => half(call, ...args));
    };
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
  '@rapid-cmi5/cmi5-build-common':
    'export const sortProjectMetas = (metas) => metas;',
  '../cmi5Builder/build': 'export const getAssetPath = () => "";',
  '../userSettings/recentProjects': `export const recentProjectsStore = {};
    export const addRecentProject = () => undefined;
    export const removeRecentProject = () => undefined;`,
};

const source = `
  import { ElectronFsHandler } from './fileSystem';
  import { removeLeftovers, replaceFile, replaceWithCopy } from './replace';

  const limits = [];
  const handler = new ElectronFsHandler(false, (text) => limits.push(text));
  const options = { onDiskLimit: (limit) => limits.push(limit) };
  const actions = {
    write: (target, text) => replaceFile(target, text, options),
    copy: (from, to) => replaceWithCopy(from, to, options),
    clean: (folder) => removeLeftovers(folder),
    handler: (method, ...args) => handler[method](...args),
  };
  const calls = JSON.parse(process.env.RC5_CALLS);
  Promise.allSettled(calls.map(([name, ...args]) => actions[name](...args)))
    .then((settled) => {
      const errors = settled.map(({ reason }) =>
        reason
          ? { name: reason.name, code: reason.code, message: reason.message }
          : null,
      );
      process.stdout.write(JSON.stringify({ errors, limits }));
    });
`;

type Call =
  | ['write', string, unknown]
  | ['copy', string, string]
  | ['clean', string]
  | ['handler', keyof ElectronFsHandler, ...string[]];

interface Ended {
  signal: string | null;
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
const run = (calls: Call[], plan: Plan = {}) =>
  new Promise<Ended>((resolve, reject) =>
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
        },
      },
      (error, stdout) => {
        if (error?.signal)
          resolve({ signal: error.signal, errors: [], limits: [] });
        else if (error) reject(error);
        else resolve({ signal: null, ...JSON.parse(stdout) });
      },
    ),
  );

const save = (faults: Fault[] = [], target = slide) =>
  run([['write', target, next]], { faults });

const read = (file: string) => fs.readFileSync(file, 'utf8');
const readIfThere = (file: string) => (fs.existsSync(file) ? read(file) : null);
const temporaries = () => fs.readdirSync(folder).filter(isTemporary);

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
      test(`${kill} ${step} leaves the ${left}, and the next start cleans up`, async () => {
        const { signal } = await save([{ step, kill }], target());
        expect(signal).toBe('SIGKILL');
        expect(readIfThere(target())).toBe(text);

        await run([['clean', folder]]);

        expect(readIfThere(target())).toBe(text);
        expect(temporaries()).toEqual([]);
      });
});

describe('a save that is refused keeps the old file', () => {
  afterEach(() => {
    expect(read(slide)).toBe(old);
    expect(temporaries()).toEqual([]);
  });

  test('in a folder that takes no new files, and names the folder', async () => {
    fs.chmodSync(folder, 0o555);

    const [error] = (await save()).errors;

    expect(error).toMatchObject({ name: 'ReplaceError', code: 'EACCES' });
    expect(error?.message).toContain(
      `The folder "${path.basename(folder)}" does not allow new files`,
    );
    expect(error?.message).not.toContain(place);
  });

  test('when the file is marked as read-only', async () => {
    fs.chmodSync(slide, 0o444);

    expect((await save()).errors[0]?.code).toBe('EACCES');
  });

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
    expect(error?.message).toContain('Another program may have it open');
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
    });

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
    test(`saves without ${step} and says so`, async () => {
      const { errors, limits } = await save([{ step, code: 'EINVAL' }]);

      expect({ errors, limits }).toEqual({ errors: [null], limits: ['flush'] });
      expect(read(slide)).toBe(next);
    });

  test('saves without permissions and says so', async () => {
    fs.chmodSync(slide, 0o755);

    const { errors, limits } = await save([
      { step: 'permissions', code: 'EPERM' },
    ]);

    expect({ errors, limits }).toEqual({
      errors: [null],
      limits: ['permissions'],
    });
    expect(read(slide)).toBe(next);
  });
});

test('a saved file keeps its permissions', async () => {
  fs.chmodSync(slide, 0o755);

  expect(await save()).toMatchObject({ errors: [null], limits: [] });
  expect(fs.statSync(slide).mode & 0o777).toBe(0o755);
});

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

  test('that is killed half way leaves the old file', async () => {
    const { signal } = await run([['copy', from, slide]], {
      faults: [{ step: 'write', kill: 'half way' }],
    });

    expect(signal).toBe('SIGKILL');
    expect(read(slide)).toBe(old);
  });
});

test('cleaning up removes only files that an earlier process of the app left', async () => {
  const name = '.rc5-tmp-slide.md-0123456789abcdef';
  const nested = path.join(folder, 'lesson');
  const outside = path.join(folder, 'outside');
  const later = new Date(Date.now() + 60_000);
  const files = {
    left: path.join(nested, name),
    newer: path.join(folder, '.rc5-tmp-slide.md-fedcba9876543210'),
    notes: path.join(folder, '.rc5-tmp-notes.md'),
    behindLink: path.join(outside, name),
  };
  for (const file of Object.values(files)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, 'text');
  }
  fs.utimesSync(files.newer, later, later);
  const link = path.join(nested, '.rc5-tmp-link.md-0123456789abcdef');
  fs.symlinkSync(files.notes, link);
  fs.symlinkSync(outside, path.join(nested, 'folder-link'));

  await run([['clean', nested]]);

  expect(fs.existsSync(files.left)).toBe(false);
  expect(fs.existsSync(files.behindLink)).toBe(true);
  expect(fs.readlinkSync(link)).toBe(files.notes);

  fs.rmSync(outside, { recursive: true });
  await run([['clean', folder]]);

  expect(fs.existsSync(files.newer)).toBe(true);
  expect(fs.existsSync(files.notes)).toBe(true);
});

describe('the project files of the app', () => {
  const author = { name: 'Author', email: 'author@example.com' };
  const project = '/localFileSystem/course-project';
  let dir: string;
  let file: string;

  const call = (method: keyof ElectronFsHandler, ...args: string[]): Call => [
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
  const stage = call('gitAdd', project, 'course/slide.md');
  const gitFiles = () =>
    fs
      .readdirSync(path.join(dir, '.git'), { recursive: true })
      .map((name) => path.basename(String(name)))
      .filter(isTemporary);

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
    await git.init({ fs, dir, defaultBranch: 'main' });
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

  const gitPoints: [string, Call, string][] = [
    ['an object', stage, 'objects'],
    ['the index', stage, '.rc5-tmp-index-'],
    ['the tree and the commit', commit, 'objects'],
    ['the branch', commit, 'heads'],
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

        expect(await damage()).toBe('');
        const again = await run([
          ['clean', dir],
          call('getStatus', project),
          call('gitLog', project),
        ]);
        expect(again.errors).toEqual([null, null, null]);
        expect(gitFiles()).toEqual([]);
        expect((await run([stage])).errors).toEqual([null]);
        expect((await run([commit])).errors).toEqual([null]);
        expect(await damage()).toBe('');
      });

  test('staging waits five seconds in all for a busy index, and leaves it whole', async () => {
    const index = path.join(dir, '.git', 'index');
    const before = fs.readFileSync(index);
    const started = Date.now();

    const [error] = (
      await run([stage], {
        faults: [{ step: 'rename', code: 'EBUSY', of: '.rc5-tmp-index-' }],
      })
    ).errors;

    expect(error?.message).toMatch(
      /^Could not stage file in project \(EBUSY\)\. It was not saved/,
    );
    expect(Date.now() - started).toBeLessThan(7500);
    expect(fs.readFileSync(index).equals(before)).toBe(true);
  }, 15_000);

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
      `Could not write "main" (EACCES). ${advice('heads')}`,
    ]);
  });

  describe('a flush of the slide that fails', () => {
    const faults: Fault[] = [{ step: 'sync', code: 'EIO', of: 'slide.md' }];

    test('is not asked for by a checkout, which writes what the history holds', async () => {
      await git.branch({ fs, dir, ref: 'other' });
      expect((await run([stage])).errors).toEqual([null]);
      expect((await run([commit])).errors).toEqual([null]);

      const checkout = call('gitCheckout', project, 'other');
      expect((await run([checkout], { faults })).errors).toEqual([null]);

      expect(read(file)).toBe(old);
    });

    test('fails taking back a stash, which can be the only copy', async () => {
      for (const [key, value] of Object.entries(author))
        await git.setConfig({ fs, dir, path: `user.${key}`, value });
      const stash = (op: string) => call('gitStash', project, op);
      expect((await run([stash('push')])).errors).toEqual([null]);
      expect(read(file)).toBe(old);

      const { errors } = await run([stash('pop')], { faults });

      expect(errors[0]?.message).toContain('"slide.md" (EIO)');
      // Git removes the file before it writes it, and keeps the stash until then.
      expect((await run([stash('pop')])).errors).toEqual([null]);
      expect(read(file)).toBe(next);
    });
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
