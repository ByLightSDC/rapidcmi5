import { configure } from '@zenfs/core';
import { IndexedDB, WebAccess } from '@zenfs/dom';
import { createFsFromVolume, Volume } from 'memfs';

import { GitFS } from './fileSystem';
import { StepTimeoutError } from './withTimeout';
import { withBuildLock } from './buildCache';
import { createWebLocks, setWebLocks } from './test/webLocks';
import { StorageHeldError, writerLockName } from './writerLock';

jest.mock('@zenfs/core', () => ({
  __esModule: true,
  configure: jest.fn(),
  fs: { promises: {}, mount: jest.fn(), umount: jest.fn() },
}));
jest.mock('@zenfs/dom', () => ({
  __esModule: true,
  IndexedDB: { create: jest.fn() },
  WebAccess: { create: jest.fn() },
}));

/** A directory handle that keeps its entries in a map and records each call. */
function fakeDirectory(name: string, children: string[] = []) {
  const entries = new Map<string, unknown>();
  const directory = {
    kind: 'directory',
    name,
    entries: async function* () {
      yield* [...entries];
    },
    keys: async function* () {
      yield* [...entries.keys()];
    },
    getDirectoryHandle: jest.fn(
      async (child: string, options?: { create?: boolean }) => {
        if (!entries.has(child)) {
          if (!options?.create) {
            throw new DOMException('Not found', 'NotFoundError');
          }
          entries.set(child, fakeDirectory(child));
        }
        return entries.get(child);
      },
    ),
    removeEntry: jest.fn(async (child: string) => {
      entries.delete(child);
    }),
    names: () => [...entries.keys()],
  };
  children.forEach((child) => entries.set(child, fakeDirectory(child)));
  return directory;
}

type FakeDirectory = ReturnType<typeof fakeDirectory>;

const pageLocks = navigator.locks;

describe('GitFS browser start', () => {
  const originalGetDirectory = navigator.storage.getDirectory;
  const indexedDbMount = { name: 'indexedDb', attributes: new Map() };
  const webAccessMount = { name: 'webAccess' };
  let root: FakeDirectory;
  let instances: GitFS[] = [];

  function createInstance() {
    const instance = new GitFS(false);
    instances.push(instance);
    instance.fs = createFsFromVolume(new Volume());
    return instance;
  }

  async function start() {
    const instance = createInstance();
    await instance.init();
    return instance;
  }

  /** The mount points that were configured without an error. */
  async function mountedPoints() {
    const { calls, results } = jest.mocked(configure).mock;
    const outcomes = await Promise.allSettled(results.map((r) => r.value));
    return Object.assign(
      {},
      ...calls
        .filter((_call, index) => outcomes[index].status === 'fulfilled')
        .map(([configuration]) => configuration.mounts),
    );
  }

  function mountedDirectory(): FakeDirectory {
    return jest.mocked(WebAccess.create).mock.calls[0][0]
      .handle as unknown as FakeDirectory;
  }

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(configure).mockResolvedValue(undefined);
    jest.mocked(IndexedDB.create).mockResolvedValue(indexedDbMount as never);
    jest.mocked(WebAccess.create).mockResolvedValue(webAccessMount as never);
    root = fakeDirectory('', ['host-data']);
    navigator.storage.getDirectory = jest.fn(
      async () => root as unknown as FileSystemDirectoryHandle,
    );
    setWebLocks(createWebLocks());
  });

  afterEach(async () => {
    for (const instance of instances) {
      await instance.closeStore('browser-store');
    }
    instances = [];
  });

  afterAll(() => {
    navigator.storage.getDirectory = originalGetDirectory;
    setWebLocks(pageLocks);
  });

  it('keeps the data that a host application stored in the root', async () => {
    await start();

    expect(root.removeEntry).not.toHaveBeenCalled();
    expect(root.names()).toContain('host-data');
  });

  it('mounts its own subdirectory instead of the root', async () => {
    await start();

    expect(root.getDirectoryHandle).toHaveBeenCalledWith(
      'rapid-cmi5-cache-v2',
      { create: true },
    );
    expect(WebAccess.create).toHaveBeenCalledTimes(1);
    expect(mountedDirectory()).toBe(
      await root.getDirectoryHandle('rapid-cmi5-cache-v2'),
    );
    expect(await mountedPoints()).toEqual({
      '/inBrowser': indexedDbMount,
      '/gitfs': webAccessMount,
    });
  });

  it('does not record access times, so projects can be read when the storage is full', async () => {
    indexedDbMount.attributes.clear();

    await start();

    expect(indexedDbMount.attributes.has('no_atime')).toBe(true);
  });

  it('removes only the build folders that no running build holds', async () => {
    const cache = (await root.getDirectoryHandle('rapid-cmi5-cache-v2', {
      create: true,
    })) as FakeDirectory;
    // A build that ended without removing its folder, as in a closed tab.
    await withBuildLock(async (name) => {
      await cache.getDirectoryHandle(name, { create: true });
    });
    let finish: () => void = () => undefined;
    const ended = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let created: (name: string) => void = () => undefined;
    const runningFolder = new Promise<string>((resolve) => {
      created = resolve;
    });
    const running = withBuildLock(async (name) => {
      await cache.getDirectoryHandle(name, { create: true });
      created(name);
      await ended;
    });

    const folder = await runningFolder;
    await start();

    expect(cache.names()).toEqual([folder]);
    expect(mountedDirectory()).toBe(cache);
    finish();
    await running;
  });

  it('leaves the build folder of an earlier version beside its own', async () => {
    // Earlier versions build every export in this one folder, which an export
    // of an older tab may be using now.
    const legacy = (await root.getDirectoryHandle('rapid-cmi5-cache', {
      create: true,
    })) as FakeDirectory;
    await legacy.getDirectoryHandle('cmi5-player', { create: true });

    await start();

    expect(legacy.removeEntry).not.toHaveBeenCalled();
    expect(legacy.names()).toEqual(['cmi5-player']);
    expect(root.names()).toEqual(
      expect.arrayContaining(['rapid-cmi5-cache', 'rapid-cmi5-cache-v2']),
    );
    expect(mountedDirectory()).toBe(
      await root.getDirectoryHandle('rapid-cmi5-cache-v2'),
    );
  });

  it('opens nothing when the browser has no Web Locks', async () => {
    setWebLocks(undefined);
    const instance = createInstance();

    await expect(instance.init()).rejects.toThrow('still stored and unchanged');
    expect(IndexedDB.create).not.toHaveBeenCalled();
    expect(root.getDirectoryHandle).not.toHaveBeenCalled();
    expect(await mountedPoints()).toEqual({});
    expect(instance.isBrowserFsLoaded).toBe(false);
  });

  it('opens nothing while another tab writes the projects', async () => {
    let close: () => void = () => undefined;
    const closed = new Promise<void>((resolve) => {
      close = resolve;
    });
    const otherTab = navigator.locks.request(
      writerLockName('browser-store'),
      () => closed,
    );
    const instance = createInstance();

    await expect(instance.init()).rejects.toBeInstanceOf(StorageHeldError);
    expect(IndexedDB.create).not.toHaveBeenCalled();
    expect(root.getDirectoryHandle).not.toHaveBeenCalled();
    expect(instance.isBrowserFsLoaded).toBe(false);

    close();
    await otherTab;
    await instance.init();
    expect(instance.isBrowserFsLoaded).toBe(true);
  });

  describe('when the projects do not open before the deadline', () => {
    let answer: (mount: unknown) => void;
    let refuse: (error: unknown) => void;
    let instance: GitFS;

    const lockIsHeld = async () =>
      (await navigator.locks.query()).held?.some(
        ({ name }) => name === writerLockName('browser-store'),
      );

    beforeEach(async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      jest.useFakeTimers();
      jest.mocked(IndexedDB.create).mockReturnValue(
        new Promise((resolve, reject) => {
          answer = resolve as typeof answer;
          refuse = reject;
        }) as never,
      );
      instance = createInstance();
      const opening = expect(instance.init()).rejects.toBeInstanceOf(
        StepTimeoutError,
      );
      await jest.advanceTimersByTimeAsync(15_000);
      await opening;
      jest.useRealTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
      jest.mocked(console.warn).mockRestore();
      answer(indexedDbMount);
    });

    it('keeps the lock, because the request can still open them', async () => {
      expect(await lockIsHeld()).toBe(true);
      expect(await mountedPoints()).toEqual({});
      expect(instance.isMountStarted).toBe(false);
    });

    it('opens them once with the same request on the next attempt', async () => {
      const retry = instance.init();
      answer(indexedDbMount);
      await retry;

      expect(IndexedDB.create).toHaveBeenCalledTimes(1);
      expect(await mountedPoints()).toHaveProperty(
        '/inBrowser',
        indexedDbMount,
      );
      expect(instance.isBrowserFsLoaded).toBe(true);
    });

    it('gives the lock back when the request fails later', async () => {
      refuse(new Error('Storage is blocked'));
      await new Promise((resolve) => setTimeout(resolve, 0));

      expect(await lockIsHeld()).toBe(false);
    });
  });

  it('gives the lock back when the projects cannot be mounted', async () => {
    jest.mocked(configure).mockRejectedValueOnce(new Error('No mount'));

    await expect(createInstance().init()).rejects.toThrow('No mount');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect((await navigator.locks.query()).held).toEqual([]);
  });

  describe('when the build cache is not available', () => {
    const failure = new DOMException('Not a directory', 'TypeMismatchError');

    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
    });

    afterEach(() => {
      jest.mocked(console.error).mockRestore();
    });

    async function expectOnlyProjectStorage() {
      const instance = await start();

      expect(await mountedPoints()).toEqual({ '/inBrowser': indexedDbMount });
      expect(instance.isBrowserFsLoaded).toBe(true);
      expect(root.removeEntry).not.toHaveBeenCalled();
    }

    it('mounts the project storage when the private file system is refused', async () => {
      navigator.storage.getDirectory = jest.fn().mockRejectedValue(failure);

      await expectOnlyProjectStorage();
    });

    it('mounts the project storage when the cache lookup fails', async () => {
      root.getDirectoryHandle.mockRejectedValue(failure);

      await expectOnlyProjectStorage();
    });

    it('mounts the project storage when the cache cannot be read', async () => {
      jest.mocked(WebAccess.create).mockRejectedValue(failure);

      await expectOnlyProjectStorage();
    });

    it('mounts the project storage when the cache mount fails', async () => {
      jest.mocked(configure).mockImplementation(async ({ mounts }) => {
        if (mounts && '/gitfs' in mounts) throw failure;
      });

      await expectOnlyProjectStorage();
    });

    it('mounts the project storage when the cache lookup never answers', async () => {
      jest.useFakeTimers();
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      try {
        root.getDirectoryHandle.mockReturnValue(new Promise(() => undefined));
        const instance = createInstance();
        void instance.init();
        // Small steps let the file system calls between the timers finish.
        for (let second = 0; second < 60; second++) {
          await jest.advanceTimersByTimeAsync(1_000);
        }

        expect(await mountedPoints()).toEqual({ '/inBrowser': indexedDbMount });
        expect(instance.isBrowserFsLoaded).toBe(true);
      } finally {
        jest.mocked(console.warn).mockRestore();
        jest.useRealTimers();
      }
    });

    it('mounts both when an old cache entry cannot be removed', async () => {
      const cache = (await root.getDirectoryHandle('rapid-cmi5-cache-v2', {
        create: true,
      })) as FakeDirectory;
      await cache.getDirectoryHandle('ended-build', { create: true });
      cache.removeEntry.mockRejectedValue(failure);

      await start();

      expect(await mountedPoints()).toEqual({
        '/inBrowser': indexedDbMount,
        '/gitfs': webAccessMount,
      });
    });
  });

  it('rejects when the project storage cannot be mounted, and can be retried', async () => {
    jest
      .mocked(IndexedDB.create)
      .mockRejectedValueOnce(new Error('Storage is blocked'));
    const instance = createInstance();

    await expect(instance.init()).rejects.toThrow('Storage is blocked');
    expect(instance.isBrowserFsLoaded).toBe(false);
    expect(await mountedPoints()).toEqual({});

    await instance.init();
    expect(instance.isBrowserFsLoaded).toBe(true);
    expect(await mountedPoints()).toHaveProperty('/inBrowser', indexedDbMount);
  });

  it('rejects a second start while the first one is still running', async () => {
    const instance = createInstance();
    const first = instance.init();

    await expect(instance.init()).rejects.toThrow('still opening');
    await first;
    expect(instance.isBrowserFsLoaded).toBe(true);
  });

  it('does not count an opened local folder as mounted project storage', async () => {
    const instance = createInstance();
    jest
      .mocked(WebAccess.create)
      .mockResolvedValue({ mkdir: jest.fn() } as never);

    await instance.openLocalDirectory(
      fakeDirectory('course') as unknown as FileSystemDirectoryHandle,
    );

    expect(instance.isBrowserFsLoaded).toBe(false);
  });
});
