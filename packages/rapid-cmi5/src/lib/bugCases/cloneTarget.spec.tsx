import { PropsWithChildren } from 'react';
import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { configure, fs, InMemory } from '@zenfs/core';

import courseBuilder from '../redux/courseBuilderReducer';
import repoManager from '../redux/repoManagerReducer';
import { useGitOperations } from '../design-tools/course-builder/GitViewer/session/useGitOperations';
import { GitFS } from '../design-tools/course-builder/GitViewer/utils/fileSystem';

// The editor and this spec share the real storage package, so that the clean up
// after a failed clone runs on the same mounts the test reads.
jest.mock('@zenfs/core', () =>
  process.getBuiltinModule('node:module').createRequire(__filename)(
    '@zenfs/core',
  ),
);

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

const originalFetch = Object.getOwnPropertyDescriptor(globalThis, 'fetch');

/** Holds work back until the test opens it. */
const createGate = () => {
  let open: () => void = () => undefined;
  const passed = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, passed };
};

let reached: ReturnType<typeof createGate>;
let release: ReturnType<typeof createGate>;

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
  throw new TypeError('Failed to fetch');
};

/**
 * Reads a file and gives null only when the file does not exist. The storage
 * package runs outside the test's realm, so its errors are matched by code.
 */
const readIfPresent = (path: string) =>
  fs.promises.readFile(path, 'utf8').catch((error: unknown) => {
    const isMissing =
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      error.code === 'ENOENT';
    if (isMissing) {
      return null;
    }
    throw error;
  });

/** Another tab creates the same project in the picked folder. */
const writeOtherProject = async () => {
  await fs.promises.mkdir(`${destination}/intro`, { recursive: true });
  await fs.promises.writeFile(otherSlide, otherText);
  expect(await readIfPresent(otherSlide)).toBe(otherText);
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

/**
 * Runs a clone, does the given work while its first folder creation is held,
 * then lets the clone finish and returns the error it gave the author.
 */
const runClone = async (whileHeld: () => Promise<void>) => {
  const startClone = renderClone();
  let outcome: unknown;
  await act(async () => {
    const clone = startClone();
    try {
      const first = await Promise.race([
        reached.passed.then(() => 'held'),
        clone.then(() => 'finished'),
      ]);
      if (first !== 'held') {
        throw Error('The clone finished before it created the project folder');
      }
      await whileHeld();
    } finally {
      release.open();
      outcome = await clone;
    }
  });
  return outcome;
};

beforeEach(async () => {
  await configure({ mounts: { [projects]: InMemory } });
  reached = createGate();
  release = createGate();
  Object.defineProperty(globalThis, 'fetch', {
    configurable: true,
    writable: true,
    value: refuseNetwork,
  });
});

afterEach(() => {
  if (originalFetch) {
    Object.defineProperty(globalThis, 'fetch', originalFetch);
  } else {
    Reflect.deleteProperty(globalThis, 'fetch');
  }
  fs.umount(projects);
});

describe('cloning a project when the network fails', () => {
  it('removes the folder that the failed clone created', async () => {
    const outcome = await runClone(async () => undefined);

    expect(outcome).toEqual(Error('Failed to fetch'));
    expect(await fs.promises.readdir(projects)).toEqual([]);
  });

  describe('while another tab creates the same project', () => {
    let slide: string | null;

    beforeEach(async () => {
      const outcome = await runClone(writeOtherProject);
      // A fixed clone may refuse the taken name instead of reaching the network.
      expect(outcome).toBeInstanceOf(Error);
      slide = await readIfPresent(otherSlide);
    });

    // A clone that fails after another tab created the same project deletes that project.
    it.failing('keeps the project of the other tab', () => {
      expect(slide).toBe(otherText);
    });
  });
});
