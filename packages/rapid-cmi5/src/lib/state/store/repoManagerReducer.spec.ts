import { configureStore } from '@reduxjs/toolkit';
import { createFsFromVolume, Volume } from 'memfs';
import { StalledReadError } from '../../services/storage/folderStore';
import { getFsInstance } from '../../services/storage/gitFsInstance';
import { fsType } from '../../services/storage/repository';
import repoManager, {
  setClipBoard,
  recalculateFileTree,
  setCurrentFileSystemType,
  setCurrentRepo,
  setFileContent,
  setSelectedFile,
} from './repoManagerReducer';

it('keeps the text of the open file when its folder does not answer', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const r = { fileSystemType: fsType.localFileSystem, repoName: 'course' };
  const fs = createFsFromVolume(
    Volume.fromJSON({ '/localFileSystem/course/a.md': 'text' }),
  );
  jest
    .spyOn(fs.promises, 'readFile')
    .mockRejectedValue(new StalledReadError('a.md'));
  getFsInstance().fs = fs;
  const store = configureStore({
    reducer: { repoManager },
    middleware: (defaults) => defaults({ serializableCheck: false }),
  });
  store.dispatch(setCurrentRepo(r));
  store.dispatch(setSelectedFile('a.md'));
  store.dispatch(setFileContent({ content: 'text', type: 'plaintext' }));

  await store.dispatch(recalculateFileTree(r));

  expect(store.getState().repoManager.fileState).toMatchObject({
    selectedFile: 'a.md',
    fileContent: 'text',
  });
});

it('keeps the file tree while it is read again, until another project opens', async () => {
  const r = { fileSystemType: fsType.localFileSystem, repoName: 'course' };
  getFsInstance().fs = createFsFromVolume(
    Volume.fromJSON({ '/localFileSystem/course/a.md': 'text' }),
  );
  const store = configureStore({
    reducer: { repoManager },
    middleware: (defaults) => defaults({ serializableCheck: false }),
  });
  const paths = () =>
    store.getState().repoManager.fileState.directoryTree.map(({ id }) => id);
  store.dispatch(setCurrentRepo(r));
  await store.dispatch(recalculateFileTree(r));
  expect(paths()).toContain('a.md');

  const reading = store.dispatch(recalculateFileTree(r));
  expect(paths()).toContain('a.md');
  await reading;

  store.dispatch(setCurrentRepo({ ...r, repoName: 'other' }));
  expect(paths()).not.toContain('a.md');
});

describe('when another project is open', () => {
  const first = { fileSystemType: fsType.localFileSystem, repoName: 'first' };
  const second = { ...first, repoName: 'second' };

  const openFirst = () => {
    const fs = createFsFromVolume(
      Volume.fromJSON({
        '/localFileSystem/first/one.md': 'first',
        '/localFileSystem/first/same.md': 'first',
        '/localFileSystem/second/two.md': 'second',
        '/localFileSystem/second/same.md': 'second',
      }),
    );
    getFsInstance().fs = fs;
    const store = configureStore({
      reducer: { repoManager },
      middleware: (defaults) => defaults({ serializableCheck: false }),
    });
    store.dispatch(setCurrentRepo(first));
    const files = () =>
      store
        .getState()
        .repoManager.fileState.directoryTree.map(({ id }) => id)
        .filter((id) => String(id).endsWith('.md'));
    return { fs, store, files };
  };

  it.each([
    ['ends', undefined],
    ['fails', new Error('Not readable')],
  ])('keeps its files when a late read of the first one %s', async (_, end) => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const { fs, store, files } = openFirst();
    let release = () => undefined as void;
    const released = new Promise<void>((resolve) => (release = resolve));
    const { readdir } = fs.promises;
    jest
      .spyOn(fs.promises, 'readdir')
      .mockImplementation(async (...args: Parameters<typeof readdir>) => {
        if (String(args[0]).includes('/first')) {
          await released;
          if (end) throw end;
        }
        return Reflect.apply(readdir, fs.promises, args);
      });
    const reading = store.dispatch(recalculateFileTree(first));

    store.dispatch(setCurrentRepo(second));
    await store.dispatch(recalculateFileTree(second));
    expect(files()).toEqual(['same.md', 'two.md']);
    release();
    await reading;

    expect(files()).toEqual(['same.md', 'two.md']);
  });

  it('keeps the text of its open file when the first one is read', async () => {
    const { store } = openFirst();
    store.dispatch(setCurrentRepo(second));
    store.dispatch(setSelectedFile('same.md'));
    store.dispatch(setFileContent({ content: 'second', type: 'markdown' }));

    await store.dispatch(recalculateFileTree(first));

    expect(store.getState().repoManager.fileState).toMatchObject({
      selectedFile: 'same.md',
      fileContent: 'second',
    });
  });
});

it.each([
  ['another project opens', setCurrentRepo('other')],
  ['another storage opens', setCurrentFileSystemType(fsType.localFileSystem)],
])('has nothing to paste after %s', (_name, change) => {
  const store = configureStore({
    reducer: { repoManager },
    middleware: (defaults) => defaults({ serializableCheck: false }),
  });
  store.dispatch(setClipBoard('field'));
  expect(store.getState().repoManager.fileState.clipBoard).toBe('field');

  store.dispatch(change);

  expect(store.getState().repoManager.fileState.clipBoard).toBeNull();
});
