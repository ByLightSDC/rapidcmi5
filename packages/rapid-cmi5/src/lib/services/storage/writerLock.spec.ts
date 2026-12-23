import { createFsFromVolume, Volume } from 'memfs';

import { createWebLocks, setWebLocks } from './test/webLocks';
import { fenceWrites } from './writeFence';
import {
  acquireWriter,
  runStorageWork,
  StorageHeldError,
  StorageLocksMissingError,
  StorageNotOwnedError,
  StorageRoot,
  writerLease,
  writerLockName,
} from './writerLock';

const pageLocks = navigator.locks;

/** A promise that the test settles. */
function pending<T = void>() {
  let resolve: (value: T) => void = () => undefined;
  let reject: (reason: unknown) => void = () => undefined;
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve;
    reject = onReject;
  });
  return { promise, resolve, reject };
}

/** Holds a lock as another tab does, until it is closed. */
async function otherTab(store: StorageRoot) {
  const holding = pending();
  const closed = pending();
  const request = navigator.locks.request(writerLockName(store), () => {
    holding.resolve();
    return closed.promise;
  });
  await holding.promise;
  return async () => {
    closed.resolve();
    await request;
  };
}

async function heldLocks() {
  const { held = [] } = await navigator.locks.query();
  return held.map(({ name }) => name);
}

/** Lets everything run that does not wait for the test. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('writer lock', () => {
  beforeEach(() => setWebLocks(createWebLocks()));

  afterEach(async () => {
    await writerLease('browser-store')?.release();
    await writerLease('picked-folders')?.release();
    setWebLocks(pageLocks);
  });

  it('refuses a store that another tab writes, until that tab closes', async () => {
    const close = await otherTab('browser-store');

    await expect(acquireWriter('browser-store')).rejects.toBeInstanceOf(
      StorageHeldError,
    );
    expect(writerLease('browser-store')).toBeUndefined();

    await close();
    expect((await acquireWriter('browser-store')).isHeld).toBe(true);
    expect(await heldLocks()).toEqual(['rapidcmi5:browser-store']);
  });

  it('waits in line for the other tab when it is given a signal', async () => {
    const close = await otherTab('browser-store');
    const lease = acquireWriter('browser-store', new AbortController().signal);
    await settle();
    expect(writerLease('browser-store')).toBeUndefined();

    await close();
    expect((await lease).isHeld).toBe(true);
  });

  it('stops waiting for the other tab when the signal aborts', async () => {
    const close = await otherTab('browser-store');
    const controller = new AbortController();
    const lease = acquireWriter('browser-store', controller.signal);
    await settle();
    controller.abort(new Error('No answer'));

    await expect(lease).rejects.toThrow('No answer');
    await close();
    expect(await heldLocks()).toEqual([]);
  });

  it('shares one lease between the parts of a page', async () => {
    const [first, second] = await Promise.all([
      acquireWriter('browser-store'),
      acquireWriter('browser-store'),
    ]);

    expect(second).toBe(first);
    expect(await acquireWriter('browser-store')).toBe(first);
  });

  it('holds both stores at the same time', async () => {
    await acquireWriter('browser-store');
    await acquireWriter('picked-folders');

    expect(await heldLocks()).toEqual([
      'rapidcmi5:browser-store',
      'rapidcmi5:picked-folders',
    ]);
  });

  it('keeps the lock after a release until a pending write has settled', async () => {
    const lease = await acquireWriter('browser-store');
    const write = pending();
    lease.track(write.promise);
    const unmount = jest.fn();

    const released = lease.release(unmount);
    await settle();
    expect(await heldLocks()).toEqual(['rapidcmi5:browser-store']);
    expect(unmount).not.toHaveBeenCalled();

    write.resolve();
    await released;
    expect(unmount).toHaveBeenCalledTimes(1);
    expect(await heldLocks()).toEqual([]);
  });

  it('keeps the lock until a pending write has failed', async () => {
    const lease = await acquireWriter('browser-store');
    const write = pending();
    lease.track(write.promise);
    const released = lease.release();
    await settle();
    expect(await heldLocks()).toEqual(['rapidcmi5:browser-store']);

    write.reject(new Error('The disk failed'));
    await expect(write.promise).rejects.toThrow('The disk failed');
    await released;
    expect(await heldLocks()).toEqual([]);
  });

  it('keeps the lock during work that began before it was held', async () => {
    const work = pending();
    const operation = runStorageWork(async () => {
      await acquireWriter('browser-store');
      await work.promise;
    });
    await settle();
    const released = writerLease('browser-store')?.release();
    await settle();
    expect(await heldLocks()).toEqual(['rapidcmi5:browser-store']);

    work.resolve();
    await operation;
    await released;
    expect(await heldLocks()).toEqual([]);
  });

  it('can be taken again right after a release', async () => {
    const lease = await acquireWriter('browser-store');
    const released = lease.release();
    const next = await acquireWriter('browser-store');
    await released;

    expect(next).not.toBe(lease);
    expect(next.isHeld).toBe(true);
  });

  it('is lost when another page steals it, and refuses the next write', async () => {
    const volume = createFsFromVolume(Volume.fromJSON({ '/inBrowser/a': '1' }));
    const fs = fenceWrites(volume);
    const lease = await acquireWriter('browser-store');
    const lost = jest.fn();
    lease.onLost(lost);
    await fs.promises.writeFile('/inBrowser/a', '2');

    const thief = pending();
    const stolen = navigator.locks.request(
      writerLockName('browser-store'),
      { steal: true },
      () => thief.promise,
    );
    await settle();

    expect(lost).toHaveBeenCalledTimes(1);
    await expect(
      fs.promises.writeFile('/inBrowser/a', '3'),
    ).rejects.toBeInstanceOf(StorageNotOwnedError);
    expect(volume.readFileSync('/inBrowser/a', 'utf8')).toBe('2');
    thief.resolve();
    await stolen;
  });

  it('is only given back after a loss once a pending write has settled', async () => {
    const lease = await acquireWriter('browser-store');
    const write = pending();
    lease.track(write.promise);

    lease.lose();
    await settle();
    expect(lease.canWrite).toBe(false);
    expect(await heldLocks()).toEqual(['rapidcmi5:browser-store']);

    write.resolve();
    await lease.closed;
    expect(await heldLocks()).toEqual([]);
  });

  describe('without Web Locks', () => {
    beforeEach(() => setWebLocks(undefined));
    afterEach(() => {
      Object.defineProperty(window, 'isSecureContext', {
        value: false,
        configurable: true,
      });
    });

    it.each([
      [false, /^Open this over HTTPS\. .*still stored and unchanged/],
      [true, /^This browser cannot .*still stored and unchanged/],
    ])('refuses a page whose secure context is %s', async (secure, message) => {
      Object.defineProperty(window, 'isSecureContext', {
        value: secure,
        configurable: true,
      });
      const refusal = acquireWriter('browser-store');

      await expect(refusal).rejects.toBeInstanceOf(StorageLocksMissingError);
      await expect(refusal).rejects.toThrow(message);
    });
  });
});

describe('write fence', () => {
  const files = {
    '/inBrowser/sandbox/a.md': 'browser',
    '/localFileSystem/course/a.md': 'picked',
    '/gitfs/build/a.md': 'build',
  };
  let volume: InstanceType<typeof Volume>;
  let fs: ReturnType<typeof fenceWrites>;

  beforeEach(() => {
    setWebLocks(createWebLocks());
    volume = Volume.fromJSON(files);
    fs = fenceWrites(createFsFromVolume(volume));
  });

  afterEach(async () => {
    await writerLease('browser-store')?.release();
    await writerLease('picked-folders')?.release();
    setWebLocks(pageLocks);
  });

  it.each([
    ['writes a file', () => fs.promises.writeFile('/inBrowser/new', 'x')],
    ['makes a folder', () => fs.promises.mkdir('/inBrowser/sandbox/new')],
    ['removes a file', () => fs.promises.unlink('/inBrowser/sandbox/a.md')],
    [
      'renames a file',
      () => fs.promises.rename('/gitfs/build/a.md', '/inBrowser/b'),
    ],
    [
      'moves a file out',
      () => fs.promises.rename('/inBrowser/sandbox/a.md', '/gitfs/b'),
    ],
    [
      'leaves by another path',
      () => fs.promises.writeFile('/gitfs/../inBrowser/x', 'x'),
    ],
    [
      'writes a picked folder',
      () => fs.promises.writeFile('/localFileSystem/course/a.md', 'x'),
    ],
  ])('refuses a call that %s without the lock', async (_name, write) => {
    await expect(write()).rejects.toBeInstanceOf(StorageNotOwnedError);
    expect(volume.toJSON()).toEqual(files);
  });

  it('allows reads and the build cache without the lock', async () => {
    expect(await fs.promises.readFile('/inBrowser/sandbox/a.md', 'utf8')).toBe(
      'browser',
    );
    await fs.promises.writeFile('/gitfs/build/a.md', 'changed');
    expect(volume.readFileSync('/gitfs/build/a.md', 'utf8')).toBe('changed');
  });

  it('allows writes only in the store whose lock is held', async () => {
    await acquireWriter('browser-store');

    await fs.promises.writeFile('/inBrowser/sandbox/a.md', 'changed');
    await expect(
      fs.promises.writeFile('/localFileSystem/course/a.md', 'changed'),
    ).rejects.toBeInstanceOf(StorageNotOwnedError);
    expect(volume.toJSON()).toEqual({
      ...files,
      '/inBrowser/sandbox/a.md': 'changed',
    });
  });

  it('keeps the lock while a write is pending', async () => {
    const write = pending();
    const slow = createFsFromVolume(volume);
    jest.spyOn(slow.promises, 'writeFile').mockReturnValue(write.promise);
    const lease = await acquireWriter('browser-store');
    const saving = fenceWrites(slow).promises.writeFile('/inBrowser/a', 'x');

    const released = lease.release();
    await settle();
    expect(await heldLocks()).toEqual(['rapidcmi5:browser-store']);
    write.resolve();
    await saving;
    await released;
    expect(await heldLocks()).toEqual([]);
  });
});
