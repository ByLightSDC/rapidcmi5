import { PropsWithChildren } from 'react';
import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';

import courseBuilder from '../redux/courseBuilderReducer';
import repoManager from '../redux/repoManagerReducer';
import { useGitOperations } from '../design-tools/course-builder/GitViewer/session/useGitOperations';
import { GitFS } from '../design-tools/course-builder/GitViewer/utils/fileSystem';

// Load the real ESM package outside Jest's browser mocks.
const { fs, configure, InMemory }: typeof import('@zenfs/core') = process
  .getBuiltinModule('node:module')
  .createRequire(__filename)('@zenfs/core');

// A clone always goes into the folder the author picked, which is mounted here.
const projects = '/localFileSystem';
const destination = `${projects}/course`;
const otherSlide = `${destination}/intro/slide-1.md`;
const otherText = 'Text the author wrote in another tab';

const request = {
  repoDirName: 'course',
  repoRemoteUrl: 'https://example.invalid/course.git',
  repoBranch: 'main',
  repoUsername: '',
  repoPassword: '',
  authorName: 'Author',
  authorEmail: 'author@example.com',
  shallowClone: false,
};

const originalFetch = globalThis.fetch;

/** Holds work back until the test opens it. */
const createGate = () => {
  let open = () => undefined as void;
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, passed };
};

let reached: ReturnType<typeof createGate>;
let release: ReturnType<typeof createGate>;
let networkCalls: number;

/**
 * Holds the clone's first folder creation at or inside the destination, which
 * comes after its check that the name is free, until the test releases it.
 */
const holdFirstFolder = (promises: typeof fs.promises): typeof fs.promises => {
  let isHeld = false;
  return new Proxy(promises, {
    get(target, name, receiver) {
      const value = Reflect.get(target, name, receiver);
      if (name !== 'mkdir' || typeof value !== 'function') return value;
      return async (...args: unknown[]) => {
        const path = String(args[0]);
        const isDestination =
          path === destination || path.startsWith(`${destination}/`);
        if (!isHeld && isDestination) {
          isHeld = true;
          reached.open();
          await release.passed;
        }
        return Reflect.apply(value, target, args);
      };
    },
  });
};

/** Every request to the remote fails as an offline browser would fail it. */
const refuseNetwork: typeof fetch = async () => {
  networkCalls += 1;
  throw new TypeError('Failed to fetch');
};

const readIfPresent = (path: string) =>
  fs.promises.readFile(path, 'utf8').catch(() => null);

/** Another tab creates the same project in the picked folder. */
const writeOtherProject = async () => {
  await fs.promises.mkdir(`${destination}/intro`, { recursive: true });
  await fs.promises.writeFile(otherSlide, otherText);
};

/** Renders the clone the clone form uses and returns a way to start it. */
const renderClone = () => {
  const instance = new GitFS(false);
  instance.fs = { ...fs, promises: holdFirstFolder(fs.promises) };
  const store = configureStore({
    reducer: { courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });
  const wrapper = ({ children }: PropsWithChildren) => (
    <Provider store={store}>{children}</Provider>
  );
  const { result } = renderHook(() => useGitOperations(instance, null), {
    wrapper,
  });
  const { cloneRemoteRepo } = result.current;
  return () =>
    cloneRemoteRepo(request).then(
      () => null,
      (error: unknown) => error,
    );
};

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  await configure({ mounts: { [projects]: InMemory } });
  reached = createGate();
  release = createGate();
  networkCalls = 0;
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: refuseNetwork,
  });
});

afterEach(() => {
  release.open();
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: originalFetch,
  });
  fs.umount(projects);
  jest.restoreAllMocks();
});

describe('cloning a project when the network fails', () => {
  it('removes the folder that the failed clone created', async () => {
    const startClone = renderClone();
    let outcome: unknown;
    await act(async () => {
      const clone = startClone();
      await reached.passed;
      release.open();
      outcome = await clone;
    });

    expect(outcome).toBeInstanceOf(Error);
    expect(networkCalls).toBeGreaterThan(0);
    expect(await fs.promises.readdir(projects)).toEqual([]);
  });

  // A clone that fails after another tab created the same project deletes that project.
  it.failing(
    'keeps a project that another tab created while the clone started',
    async () => {
      const startClone = renderClone();
      let outcome: unknown;
      await act(async () => {
        const clone = startClone();
        await reached.passed;
        await writeOtherProject();
        release.open();
        outcome = await clone;
      });
      expect(outcome).toBeInstanceOf(Error);

      expect(await readIfPresent(otherSlide)).toBe(otherText);
    },
  );
});
