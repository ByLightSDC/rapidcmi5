import { ReactNode, useContext } from 'react';
import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { commonAppReducer } from '@rapid-cmi5/ui';
import courseBuilder from '../store/courseBuilderReducer';
import repoManager from '../store/repoManagerReducer';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { TestFolder } from '../../services/storage/test/folderHandle';
import {
  createWebLocks,
  setWebLocks,
} from '../../services/storage/test/webLocks';
import { StagingNotConfirmedError } from '../../services/git/gitErrors';
import { GitContext, GitContextProvider } from './GitContext';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => () => undefined,
}));
jest.mock('./usePublishActions', () => ({ usePublishActions: () => ({}) }));

// Git needs a file system that has promises, also when it only uses folders.
jest.mock('@zenfs/core', () => {
  const { createFsFromVolume, Volume } =
    jest.requireActual<typeof import('memfs')>('memfs');
  return {
    fs: createFsFromVolume(new Volume()),
    StoreFS: class {},
    SyncTransaction: class {},
    Sync: (FileSystem: unknown) => FileSystem,
  };
});

// IndexedDB in Jest cannot store a directory handle.
const mockSaved = new Map<string, unknown>();
jest.mock('idb-keyval', () => ({
  get: async (key: string) => mockSaved.get(key),
  getMany: async (keys: string[]) => keys.map((key) => mockSaved.get(key)),
  keys: async () => [...mockSaved.keys()],
  set: async (key: string, value: unknown) => {
    mockSaved.set(key, value);
  },
  del: async (key: string) => {
    mockSaved.delete(key);
  },
}));

const pageLocks = navigator.locks;
const originalPicker = window.showDirectoryPicker;
const slide = 'course/intro/slide-1.md';
let fs: ReturnType<typeof createNewFsInstance>;

afterEach(async () => {
  await fs.closeStore('picked-folders');
  window.showDirectoryPicker = originalPicker;
  setWebLocks(pageLocks);
  mockSaved.clear();
});

describe.each(['before', 'after'])('reading status %s staging', (when) => {
  it.each([
    ['NotReadableError', `"${slide}": it could not be read.`],
    [
      'NotAllowedError',
      'RapidCMI5 needs permission to the folder "course" again.',
    ],
  ])(
    'names the problem in the staging warning for %s',
    async (name, reason) => {
      setWebLocks(createWebLocks());
      const folder = new TestFolder();
      folder.put('.rapid-git/HEAD', 'ref: refs/heads/main\n');
      folder.put(
        '.rapid-git/config',
        '[core]\n\trepositoryformatversion = 0\n',
      );
      folder.put(slide, 'Slide text');
      window.showDirectoryPicker = async () => folder.handle();
      fs = createNewFsInstance(false);
      const store = configureStore({
        reducer: { commonApp: commonAppReducer, courseBuilder, repoManager },
        middleware: (getDefault) => getDefault({ serializableCheck: false }),
      });
      const { result } = renderHook(() => useContext(GitContext), {
        wrapper: ({ children }: { children: ReactNode }) => (
          <Provider store={store}>
            <GitContextProvider>{children}</GitContextProvider>
          </Provider>
        ),
      });
      await act(async () => {
        await result.current.openLocalRepo();
      });

      let indexWritten = false;
      folder.afterClose = (path) => {
        if (path === '.rapid-git/index') indexWritten = true;
      };
      folder.beforeRead = (call, path) => {
        if (call !== 'getFile' || path !== slide) return;
        if (when === 'after' && !indexWritten) return;
        if (name === 'NotAllowedError') folder.permission = 'prompt';
        throw new DOMException('https://example.com/private.git', name);
      };

      await act(async () => {
        const staging = result.current.handleStageAll(false, [slide]);
        await expect(staging).rejects.toBeInstanceOf(StagingNotConfirmedError);
        expect(indexWritten).toBe(when === 'after');
        await expect(staging).rejects.toMatchObject({
          message: `Could not confirm which files were staged in Git. ${reason} Check the Git view before committing.`,
        });
      });
    },
  );
});
