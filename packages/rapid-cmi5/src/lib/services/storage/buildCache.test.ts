import { createFsFromVolume, Volume } from 'memfs';
import { join } from 'path-browserify';

import { GitFS } from '../../design-tools/course-builder/GitViewer/utils/fileSystem';
import { BUILD_CACHE_ROOT } from './buildCache';

describe('the build folder of an export', () => {
  function createInstance() {
    const instance = new GitFS(false);
    instance.fs = createFsFromVolume(new Volume());
    return instance;
  }

  const cacheEntries = (instance: GitFS) =>
    instance.fs.promises.readdir(BUILD_CACHE_ROOT);

  it('is a new folder for each build and is removed when the build ends', async () => {
    const instance = createInstance();
    const build = (folder: string) =>
      instance.fs.promises
        .writeFile(join(folder, 'cmi5.xml'), '<courseStructure/>')
        .then(() => folder);

    const folders = await Promise.all([
      instance.withBuildFolder(build),
      instance.withBuildFolder(build),
    ]);

    expect(new Set(folders).size).toBe(2);
    expect(await cacheEntries(instance)).toEqual([]);
  });

  it('is removed when the build fails, and the failure reaches the caller', async () => {
    const instance = createInstance();

    await expect(
      instance.withBuildFolder(async (folder) => {
        await instance.fs.promises.mkdir(join(folder, 'compiled_course'));
        throw new Error('The package could not be built');
      }),
    ).rejects.toThrow('The package could not be built');

    expect(await cacheEntries(instance)).toEqual([]);
  });
});
