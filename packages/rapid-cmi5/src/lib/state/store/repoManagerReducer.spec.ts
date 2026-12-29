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
  await store.dispatch(recalculateFileTree(r));
  expect(paths()).toContain('a.md');

  const reading = store.dispatch(recalculateFileTree(r));
  expect(paths()).toContain('a.md');
  await reading;

  store.dispatch(setCurrentRepo({ ...r, repoName: 'other' }));
  expect(paths()).not.toContain('a.md');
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
