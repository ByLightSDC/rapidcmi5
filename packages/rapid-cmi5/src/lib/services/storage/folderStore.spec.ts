import * as git from 'isomorphic-git';
import { FolderStore } from './folderStore';
import { TestFolder } from './test/folderHandle';

const refuse =
  (call: string, name = 'QuotaExceededError') =>
  (made: string) => {
    if (made === call) throw new DOMException('Refused', name);
  };

let folder: TestFolder;
let store: FolderStore;
let tracked: Promise<unknown>[];
const open = (target = folder) =>
  new FolderStore(target.handle(), (change) => tracked.push(change));

beforeEach(() => {
  tracked = [];
  folder = new TestFolder();
  store = open();
});

afterEach(() => jest.useRealTimers());

it('leaves a replacement with the same size and timestamp after a failed clone', async () => {
  const parent = new FolderStore(
    folder.handle(),
    (change) => tracked.push(change),
    true,
  );
  await parent.writeFile('/notes.md', 'ours');
  const entry = folder.root.get('notes.md');
  if (!entry || entry instanceof Map) throw new Error('Missing file');
  entry.bytes.set(new TextEncoder().encode('mine'));
  await parent.removeMade('/notes.md');
  expect(folder.text('notes.md')).toBe('mine');
});

describe('reading', () => {
  it('sees what another program wrote', async () => {
    for (const text of ['short', 'a much longer text', 'x']) {
      folder.put('a.md', text);
      expect(await store.readFile('/a.md', 'utf8')).toBe(text);
      expect(await store.readFile('/a.md', { encoding: 'utf8' })).toBe(text);
    }
  });

  it('sees the size that another program gave a file', async () => {
    for (const text of ['short', 'a much longer text', 'x']) {
      folder.put('a.md', text);
      expect(await store.stat('/a.md')).toMatchObject({ size: text.length });
    }
  });

  it('keeps a byte order mark', async () => {
    await store.writeFile('/a.md', '\uFEFFtext');
    expect(await store.readFile('/a.md', 'utf8')).toBe('\uFEFFtext');
  });

  it('sees that another program put a folder in the place of a file', async () => {
    folder.put('a', 'text');
    await store.readFile('/a');
    folder.root.delete('a');
    await expect(store.stat('/a')).rejects.toMatchObject({ code: 'ENOENT' });
    folder.put('a', 'text');
    await store.readFile('/a');
    folder.root.delete('a');
    folder.put('a/b.md', 'text');
    expect((await store.stat('/a')).isDirectory()).toBe(true);
    await expect(store.readFile('/a')).rejects.toMatchObject({
      code: 'EISDIR',
    });
  });

  it.each(['readFile', 'lstat'] as const)(
    'looks up the name of a file only once: %s',
    async (call) => {
      folder.put('lesson/a.md', 'text');
      const lookups: string[] = [];
      folder.before = (_, path) => lookups.push(path);
      for (let read = 0; read < 3; read++) await store[call]('/lesson/a.md');
      expect(lookups).toEqual(['lesson', 'lesson/a.md']);
    },
  );

  it('finds a folder that another program replaced', async () => {
    folder.put('lesson/a.md', 'old');
    await store.readFile('/lesson/a.md');
    folder.root.delete('lesson');
    await expect(store.readdir('/lesson')).rejects.toMatchObject({
      code: 'ENOENT',
    });
    folder.put('lesson/b.md', 'new');
    expect(await store.readdir('/lesson')).toEqual(['b.md']);
  });

  it.each([
    ['readFile', '/missing', 'ENOENT'],
    ['readFile', '/missing/a', 'ENOENT'],
    ['readFile', '/a.md/b', 'ENOTDIR'],
    ['readFile', '/lesson', 'EISDIR'],
    ['readdir', '/missing', 'ENOENT'],
    ['readdir', '/a.md', 'ENOTDIR'],
    ['stat', '/missing', 'ENOENT'],
    ['lstat', '/a.md/b', 'ENOTDIR'],
    ['unlink', '/missing', 'ENOENT'],
    ['unlink', '/lesson', 'EISDIR'],
    ['rmdir', '/missing', 'ENOENT'],
    ['rmdir', '/a.md', 'ENOTDIR'],
    ['rmdir', '/lesson', 'ENOTEMPTY'],
    ['rmdir', '/', 'EBUSY'],
    ['mkdir', '/lesson', 'EEXIST'],
    ['mkdir', '/a.md', 'EEXIST'],
    ['mkdir', '/missing/a', 'ENOENT'],
    ['readlink', '/a.md', 'EINVAL'],
  ] as const)('%s of %s fails with %s', async (call, path, code) => {
    folder.put('a.md', 'a');
    folder.put('lesson/b.md', 'b');
    await expect(store[call](path)).rejects.toMatchObject({ code });
    expect(folder.files()).toEqual(['a.md', 'lesson/b.md']);
  });
});

describe('writing', () => {
  it('keeps a file that is there when a new one is asked for', async () => {
    await store.writeFile('/new.md', 'first', { flag: 'wx' });

    await expect(
      store.writeFile('/new.md', 'second', { flag: 'wx' }),
    ).rejects.toMatchObject({ code: 'EEXIST' });

    expect(folder.text('new.md')).toBe('first');
  });

  const image = new Uint8Array([137, 80, 78, 71, 0, 255]);

  it('writes the bytes of the call although the caller changes them', async () => {
    const bytes = image.slice();
    const saved = store.writeFile('/photo.png', bytes);
    bytes.fill(0);
    await saved;
    expect(await store.readFile('/photo.png')).toEqual(image);
  });

  it.each(['createWritable', 'write', 'close'])(
    'keeps the old bytes when %s is refused',
    async (call) => {
      folder.put('a.md', 'old text');
      folder.put('photo.png', image);
      folder.before = refuse(call);
      for (const [path, data] of [
        ['/a.md', 'new text'],
        ['/photo.png', new Uint8Array([1, 2, 3])],
      ] as const) {
        await expect(store.writeFile(path, data)).rejects.toMatchObject({
          code: 'ENOSPC',
        });
      }
      folder.before = () => undefined;
      expect(folder.text('a.md')).toBe('old text');
      expect(await store.readFile('/photo.png')).toEqual(image);
      // The file is free again for the next attempt.
      await store.writeFile('/a.md', 'new text');
      expect(folder.text('a.md')).toBe('new text');
    },
  );

  it.each(['createWritable', 'write', 'close'])(
    'leaves no new file when %s is refused',
    async (call) => {
      folder.before = refuse(call);
      await expect(store.writeFile('/a.md', 'text')).rejects.toThrow('full');
      expect(folder.files()).toEqual([]);
    },
  );

  it('keeps a new file that another program filled meanwhile', async () => {
    folder.before = (call) => {
      if (call !== 'write') return;
      folder.put('a.md', 'of another program');
      throw new DOMException('Refused', 'QuotaExceededError');
    };
    await expect(store.writeFile('/a.md', 'text')).rejects.toThrow();
    expect(folder.text('a.md')).toBe('of another program');
  });

  it('succeeds when the bytes are there although the browser reports an error', async () => {
    folder.afterClose = () => {
      throw new DOMException('Unknown', 'UnknownError');
    };
    await store.writeFile('/a.md', 'text');
    expect(folder.text('a.md')).toBe('text');
  });

  it('fails when another program changes the file during the save', async () => {
    folder.afterClose = (path) => folder.put(path, 'texT');
    await expect(store.writeFile('/a.md', 'text')).rejects.toThrow(
      'another program changed it',
    );
  });

  it('checks a file that is larger than one part', async () => {
    const large = new Uint8Array(9 * 1024 * 1024).fill(7);
    await store.writeFile('/large.bin', large);
    folder.afterClose = (path) => {
      const changed = large.slice();
      changed[changed.length - 1] = 8;
      folder.put(path, changed);
    };
    await expect(store.writeFile('/large.bin', large)).rejects.toThrow();
  });

  it('keeps other writers out where the browser can', async () => {
    await store.writeFile('/a.md', 'text');
    expect(folder.writerOptions).toEqual({
      keepExistingData: false,
      mode: 'exclusive',
    });
  });

  it('writes in a browser that does not know this writer mode', async () => {
    folder.before = (call) => {
      if (call === 'createWritable' && folder.writerOptions?.mode)
        throw new TypeError('Not a valid enum value');
    };
    await store.writeFile('/a.md', 'text');
    expect(folder.text('a.md')).toBe('text');
    expect(folder.writerOptions).toEqual({ keepExistingData: false });
  });

  it('writes one path in order', async () => {
    await Promise.all(
      ['1', '2', '3'].map((text) => store.writeFile('/a.md', text)),
    );
    expect(folder.text('a.md')).toBe('3');
  });

  it('can create a folder again after a refusal', async () => {
    folder.before = refuse('getDirectoryHandle', 'NoModificationAllowedError');
    await expect(store.mkdir('/lesson')).rejects.toMatchObject({
      code: 'EBUSY',
    });
    folder.before = () => undefined;
    expect(await store.readdir('/')).toEqual([]);
    await store.mkdir('/lesson/one', { recursive: true });
    await store.mkdir('/lesson/one', { recursive: true });
    expect(await store.readdir('/lesson')).toEqual(['one']);
  });
});

describe('a write that never ends', () => {
  it('holds the file, refuses later writes and never runs a waiting one', async () => {
    jest.useFakeTimers();
    folder.put('a.md', 'old');
    let finish = () => undefined as void;
    folder.before = (call) =>
      call === 'close'
        ? new Promise<void>((resolve) => (finish = resolve))
        : undefined;
    const results = Promise.allSettled([
      store.writeFile('/a.md', 'first'),
      store.writeFile('/a.md', 'second'),
    ]);
    await jest.advanceTimersByTimeAsync(60_000);
    for (const result of await results)
      expect(result).toMatchObject({
        reason: { name: 'StalledWriteError', code: 'EBUSY' },
      });
    await expect(store.writeFile('/a.md', 'third')).rejects.toThrow(
      'Download your latest edits',
    );
    expect(folder.text('a.md')).toBe('old');
    // Other files stay writable, and the tab keeps its lock for this one.
    folder.before = () => undefined;
    await store.writeFile('/b.md', 'b');
    expect(tracked).toHaveLength(3);

    finish();
    await Promise.allSettled(tracked);
    expect(folder.text('a.md')).toBe('first');
    await store.writeFile('/a.md', 'fourth');
    expect(folder.text('a.md')).toBe('fourth');
  });
});

describe('a removal that does not end', () => {
  const stall = async (path = 'a.md') => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    folder.put('a.md', 'text');
    const removal = folder.pause('removeEntry', path);
    const renaming = store.rename('/a.md', '/b.md').then(
      () => undefined,
      (error: unknown) => error,
    );
    await removal.started;
    await jest.advanceTimersByTimeAsync(61_000);
    return { removal, error: await renaming };
  };

  afterEach(() => jest.restoreAllMocks());

  it('leaves the copy, and names it to the author', async () => {
    const { removal, error } = await stall();
    expect(error).toMatchObject({
      name: 'StalledMoveError',
      message: expect.stringContaining('"b.md"'),
    });
    expect(folder.text('b.md')).toBe('text');

    removal.resume();
    await Promise.allSettled(tracked);
    expect(folder.files()).toEqual(['b.md']);
    expect(folder.text('b.md')).toBe('text');
  });

  it('leaves the copy alone also when the removal is refused', async () => {
    let isRefused = false;
    folder.before = (call) => {
      if (call !== 'removeEntry' || isRefused) return;
      isRefused = true;
      throw new DOMException('Refused', 'NoModificationAllowedError');
    };
    const { removal } = await stall();
    removal.resume();
    await jest.runAllTimersAsync();
    expect(isRefused).toBe(true);
    expect(folder.files()).toEqual(['b.md']);
    expect(folder.text('b.md')).toBe('text');
  });

  it('ends a change of case under the new name', async () => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    folder.put('a.md', 'text');
    let isRefused = false;
    folder.before = (call, path) => {
      if (call !== 'removeEntry' || path === 'a.md' || isRefused) return;
      isRefused = true;
      throw new DOMException('Refused', 'NoModificationAllowedError');
    };
    const removal = folder.pause('removeEntry', '.a.md.renaming');
    const renaming = expect(
      store.moveThrough('/a.md', '/.a.md.renaming', '/A.md'),
    ).rejects.toThrow('"A.md" is complete');
    await removal.started;
    await jest.advanceTimersByTimeAsync(61_000);
    await renaming;
    expect(folder.files()).toEqual(['.a.md.renaming', 'A.md']);
    removal.resume();
    await jest.runAllTimersAsync();
    expect(isRefused).toBe(true);
    expect(folder.files()).toEqual(['A.md']);
  });

  it('needs no temporary name where the case tells two files apart', async () => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    folder.put('a.md', 'text');
    const removal = folder.pause('removeEntry', 'a.md');
    const renaming = expect(store.rename('/a.md', '/A.md')).rejects.toThrow(
      '"A.md" is complete',
    );
    await removal.started;
    await jest.advanceTimersByTimeAsync(61_000);
    await renaming;
    expect(folder.files()).toEqual(['a.md', 'A.md']);
    removal.resume();
    await jest.runAllTimersAsync();
    expect(folder.files()).toEqual(['A.md']);
  });

  it('is a finished move when the file is gone although it was refused', async () => {
    folder.put('a.md', 'text');
    folder.before = (call) => {
      if (call !== 'removeEntry') return;
      folder.root.delete('a.md');
      throw new DOMException('Unknown', 'UnknownError');
    };
    await store.rename('/a.md', '/b.md');
    expect(folder.files()).toEqual(['b.md']);
  });

  it('holds the old name until then, and not the new one', async () => {
    const { removal } = await stall();
    for (const change of [
      store.writeFile('/a.md', 'new'),
      store.rename('/a.md', '/c.md'),
    ])
      await expect(change).rejects.toMatchObject({
        name: 'StalledWriteError',
      });
    await store.writeFile('/b.md', 'new');
    removal.resume();
    await Promise.allSettled(tracked);
    expect(folder.files()).toEqual(['b.md']);
    expect(folder.text('b.md')).toBe('new');
  });
});

describe('a large file on a slow drive', () => {
  const large = new Uint8Array(9 * 1024 * 1024).fill(7);
  /** Lets each part take this long. Three of them are more than the limit. */
  const PART_MS = 40_000;
  const slowly = () =>
    new Promise<void>((resolve) => setTimeout(resolve, PART_MS));
  /** Answers for so many parts of a file, and then not any more. */
  const answerFor = (parts: number, call: string) => {
    let answered = 0;
    return (made: string) => {
      if (made !== call) return undefined;
      return answered++ < parts ? slowly() : new Promise(() => undefined);
    };
  };

  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => jest.restoreAllMocks());

  it('is read, written and moved however long that takes', async () => {
    folder.put('video.mp4', large);
    const wait = (call: string) =>
      call === 'write' || call === 'part' ? slowly() : undefined;
    folder.before = wait;
    folder.beforeRead = wait;
    const work = Promise.all([
      store.readFile('/video.mp4'),
      store.writeFile('/copy.mp4', large),
      // This one waits for the write before it, which takes longer than the limit.
      store.writeFile('/copy.mp4', 'text'),
      store.rename('/video.mp4', '/moved.mp4'),
    ]).then(() => 'done');
    await jest.advanceTimersByTimeAsync(30 * PART_MS);
    expect(await work).toBe('done');
    expect(folder.files().sort()).toEqual(['copy.mp4', 'moved.mp4']);
    expect(folder.text('copy.mp4')).toBe('text');
  });

  it('counts the end of a write as progress', async () => {
    folder.before = (call) => (call === 'close' ? slowly() : undefined);
    folder.beforeRead = (call) => (call === 'part' ? slowly() : undefined);
    const writing = store.writeFile('/a.md', 'text').then(() => 'done');
    await jest.advanceTimersByTimeAsync(3 * PART_MS);
    expect(await writing).toBe('done');
  });

  it('ends a read once no further part comes', async () => {
    folder.put('video.mp4', large);
    folder.beforeRead = answerFor(2, 'part');
    const onEnd = jest.fn();
    store.readFile('/video.mp4').catch(onEnd);
    await jest.advanceTimersByTimeAsync(2 * PART_MS + 59_000);
    expect(onEnd).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1_000);
    expect(onEnd).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'StalledReadError' }),
    );
  });

  it('ends a write once no further part is taken, and keeps the old file', async () => {
    folder.put('video.mp4', 'old');
    folder.before = answerFor(2, 'write');
    const onEnd = jest.fn();
    store.writeFile('/video.mp4', large).catch(onEnd);
    await jest.advanceTimersByTimeAsync(2 * PART_MS + 59_000);
    expect(onEnd).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1_000);
    expect(onEnd).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'StalledWriteError' }),
    );
    expect(folder.text('video.mp4')).toBe('old');
  });
});

describe('a call that does not answer', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    folder.put('lesson/a.md', 'text');
  });
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['readFile', '/lesson/a.md', 'getFile'],
    ['stat', '/lesson/a.md', 'getFile'],
    ['readdir', '/lesson', 'keys'],
    ['lstat', '/lesson/a.md', 'getDirectoryHandle'],
  ] as const)('ends %s of %s when %s hangs', async (call, path, hanging) => {
    const never = (made: string) =>
      made === hanging ? new Promise(() => undefined) : undefined;
    folder.before = never;
    folder.beforeRead = never;
    const reading = expect(store[call](path)).rejects.toMatchObject({
      name: 'StalledReadError',
    });
    await jest.advanceTimersByTimeAsync(61_000);
    await reading;
  });

  it('stops a write that was given up before it changed anything', async () => {
    const lookup = folder.pause('getFileHandle', 'lesson/b.md');
    const saving = expect(
      store.writeFile('/lesson/b.md', 'late'),
    ).rejects.toMatchObject({ name: 'StalledWriteError' });
    await lookup.started;
    await jest.advanceTimersByTimeAsync(61_000);
    await saving;
    lookup.resume();
    await Promise.allSettled(tracked);
    expect(folder.files()).toEqual(['lesson/a.md']);
  });
});

describe('permission', () => {
  beforeEach(() => {
    folder.before = refuse('getFileHandle', 'NotAllowedError');
  });

  it('is asked for again when the browser took it back', async () => {
    folder.permission = 'prompt';
    await expect(store.writeFile('/a.md', 'a')).rejects.toMatchObject({
      name: 'FolderPermissionError',
      folderName: 'course',
      code: 'EACCES',
    });
  });

  it('is not the reason of a refusal while it stands', async () => {
    await expect(store.writeFile('/a.md', 'a')).rejects.toMatchObject({
      name: 'FolderFileError',
      code: 'EACCES',
    });
  });
});

describe('removing', () => {
  it('stops at an entry that the browser hides', async () => {
    folder.put('lesson/link', 'elsewhere');
    folder.hidden.add('lesson/link');
    expect(await store.readdir('/lesson')).toEqual([]);
    await expect(store.rmdir('/lesson')).rejects.toMatchObject({
      code: 'ENOTEMPTY',
    });
    await store.rm('/lesson', { recursive: true });
    expect(folder.files()).toEqual([]);
  });

  it('forgives a missing path only when asked to', async () => {
    await expect(store.rm('/a')).rejects.toMatchObject({ code: 'ENOENT' });
    await store.rm('/a', { force: true });
  });
});

describe('renaming', () => {
  it('keeps both files when another program changes one of them', async () => {
    folder.put('a.md', 'text');
    let isRefused = false;
    folder.before = (call) => {
      if (call !== 'removeEntry' || isRefused) return;
      isRefused = true;
      folder.put('b.md', 'of another program');
      throw new DOMException('Refused', 'NoModificationAllowedError');
    };
    await expect(store.rename('/a.md', '/b.md')).rejects.toThrow('"b.md"');
    expect(folder.text('a.md')).toBe('text');
    expect(folder.text('b.md')).toBe('of another program');
  });

  it('moves a file', async () => {
    folder.put('a.md', 'text');
    await store.mkdir('/lesson');
    await store.rename('/a.md', '/lesson/b.md');
    expect(folder.files()).toEqual(['lesson/b.md']);
    expect(folder.text('lesson/b.md')).toBe('text');
  });

  it('gives the old name back when only the case changes and that fails', async () => {
    const disk = new TestFolder('course', true);
    disk.put('a.md', 'text');
    disk.before = (call, path) => {
      if (call === 'createWritable' && path === 'A.md')
        throw new DOMException('Refused', 'QuotaExceededError');
    };
    await expect(open(disk).rename('/a.md', '/A.md')).rejects.toMatchObject({
      code: 'ENOSPC',
    });
    expect(disk.files()).toEqual(['a.md']);
    expect(disk.text('a.md')).toBe('text');
  });

  it('does not replace another file', async () => {
    folder.put('a.md', 'a');
    folder.put('b.md', 'b');
    await expect(store.rename('/a.md', '/b.md')).rejects.toMatchObject({
      code: 'EEXIST',
    });
    expect([folder.text('a.md'), folder.text('b.md')]).toEqual(['a', 'b']);
  });

  it.each(['close', 'removeEntry'])(
    'leaves one whole file when %s is refused',
    async (call) => {
      folder.put('a.md', 'text');
      let isRefused = false;
      folder.before = (made, path) => {
        if (made !== call || isRefused || path === 'c.md') return;
        isRefused = true;
        throw new DOMException('Refused', 'NoModificationAllowedError');
      };
      await expect(store.rename('/a.md', '/b.md')).rejects.toThrow();
      expect(folder.files()).toEqual(['a.md']);
      expect(folder.text('a.md')).toBe('text');
    },
  );

  it.each([true, false])(
    'changes only the case of a name when the disk ignores case: %s',
    async (ignoresCase) => {
      folder = new TestFolder('course', ignoresCase);
      store = open();
      folder.put('Photo.PNG', 'image');
      await store.rename('/Photo.PNG', '/photo.png');
      expect(folder.files()).toEqual(['photo.png']);
      expect(folder.text('photo.png')).toBe('image');
    },
  );
});

describe('Git', () => {
  const dir = '/course';
  const author = { name: 'Author', email: 'author@example.com' };
  // Git gets the store through the same shape as every other file system here.
  const repo = () => {
    const at = (path: string) => path.slice(dir.length);
    const calls = {
      readFile: async (path: string, options?: string) =>
        store.readFile(at(path), options),
      writeFile: async (path: string, data: Uint8Array, options?: object) =>
        store.writeFile(at(path), data, options),
      unlink: async (path: string) => store.unlink(at(path)),
      readdir: async (path: string) => store.readdir(at(path)),
      mkdir: async (path: string) => store.mkdir(at(path)),
      rmdir: async (path: string) => store.rmdir(at(path)),
      stat: async (path: string) => store.stat(at(path)),
      lstat: async (path: string) => store.lstat(at(path)),
      readlink: async (path: string, options?: { encoding?: string }) =>
        store.readlink(at(path), options),
      symlink: async (target: string, path: string) =>
        store.symlink(target, at(path)),
    };
    return { fs: { promises: calls }, dir, gitdir: `${dir}/.rapid-git` };
  };
  const modes = async (ref: string) =>
    git.walk({
      ...repo(),
      trees: [git.TREE({ ref })],
      map: async (path, [entry]) =>
        entry && (await entry.type()) === 'blob'
          ? [path, (await entry.mode()).toString(8)]
          : undefined,
    });

  it('commits, reads the status and checks out', async () => {
    await git.init({ ...repo(), defaultBranch: 'main' });
    await store.writeFile('/a.md', 'one');
    await git.add({ ...repo(), filepath: 'a.md' });
    const first = await git.commit({ ...repo(), message: 'First', author });
    await store.writeFile('/a.md', 'two');
    expect(await git.status({ ...repo(), filepath: 'a.md' })).toBe('*modified');
    await git.add({ ...repo(), filepath: 'a.md' });
    await git.commit({ ...repo(), message: 'Second', author });
    await git.checkout({ ...repo(), ref: first, force: true });
    expect(folder.text('a.md')).toBe('one');
    expect(await git.status({ ...repo(), filepath: 'a.md' })).toBe(
      'unmodified',
    );
  });

  it('keeps a link and an executable when another file is committed', async () => {
    await git.init({ ...repo(), defaultBranch: 'main' });
    const blob = (text: string) =>
      git.writeBlob({ ...repo(), blob: new TextEncoder().encode(text) });
    for (const [filepath, mode, text] of [
      ['a.md', 0o100644, 'text'],
      ['link', 0o120000, 'a.md'],
      ['run.sh', 0o100755, 'echo'],
    ] as const) {
      const oid = await blob(text);
      await git.updateIndex({ ...repo(), filepath, oid, mode, add: true });
    }
    await git.commit({ ...repo(), message: 'First', author });
    await git.checkout({ ...repo(), force: true });
    expect(folder.text('link')).toBe('a.md');
    expect((await store.lstat('/link')).isSymbolicLink()).toBe(true);

    await store.writeFile('/a.md', 'changed');
    await git.add({ ...repo(), filepath: ['a.md', 'link', 'run.sh'] });
    await git.commit({ ...repo(), message: 'Second', author });

    expect(await modes('HEAD')).toEqual([
      ['a.md', '100644'],
      ['link', '120000'],
      ['run.sh', '100755'],
    ]);
  });
});

describe('after the project was given up', () => {
  it('creates no file when that happens while it looks for the name', async () => {
    const made: string[] = [];
    folder.before = (call, path) => {
      if (call !== 'getDirectoryHandle') made.push(`${call} ${path}`);
      store.refuseWrites();
    };
    await expect(store.writeFile('/a.md', 'text')).rejects.toMatchObject({
      name: 'StorageNotOwnedError',
    });
    expect(made).toEqual(['getFileHandle a.md']);
  });

  it('does not clean up what may belong to the next writer', async () => {
    folder.before = (call) => {
      if (call !== 'write') return;
      store.refuseWrites();
      throw new DOMException('Refused', 'QuotaExceededError');
    };
    await expect(store.writeFile('/a.md', 'text')).rejects.toThrow();
    expect(folder.files()).toEqual(['a.md']);
  });

  it('creates nothing, not even for a moment', async () => {
    const made: string[] = [];
    folder.before = (_, path) => made.push(path);
    store.refuseWrites();
    const refusal = { name: 'StorageNotOwnedError' };
    await expect(store.writeFile('/a.md', 'text')).rejects.toMatchObject(
      refusal,
    );
    await expect(store.symlink('a.md', '/link')).rejects.toMatchObject(refusal);
    await expect(store.mkdir('/lesson')).rejects.toMatchObject(refusal);
    expect(made).toEqual([]);
  });

  it('keeps a folder whose removal had begun', async () => {
    folder.put('lesson/a.md', 'text');
    folder.before = (call) => {
      if (call === 'getDirectoryHandle') store.refuseWrites();
    };
    await expect(
      store.rm('/lesson', { recursive: true }),
    ).rejects.toMatchObject({ name: 'StorageNotOwnedError' });
    expect(folder.files()).toEqual(['lesson/a.md']);
  });
});
