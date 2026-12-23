import { configureStore } from '@reduxjs/toolkit';
import { createFsFromVolume, Volume } from 'memfs';
import { StalledReadError } from '../../services/storage/folderStore';
import { getFsInstance } from '../../services/storage/gitFsInstance';
import { fsType } from '../../services/storage/repository';
import repoManager, {
  recalculateFileTree,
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
