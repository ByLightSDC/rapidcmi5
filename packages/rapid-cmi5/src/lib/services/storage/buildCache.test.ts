import { createFsFromVolume, Volume } from 'memfs';
import { join } from 'path-browserify';

import { CourseData } from '@rapid-cmi5/cmi5-build-common';
import YAML from 'yaml';

import { fsType } from '../../redux/repoManagerReducer';
import {
  getRepoPath,
  GitFS,
} from '../../design-tools/course-builder/GitViewer/utils/fileSystem';
import { BUILD_CACHE_ROOT } from './buildCache';

const repo = { repoName: 'atlas', fileSystemType: fsType.inBrowser };
const player = {
  'index.html': '<html></html>',
  'cfg.json': '{}',
  'favicon.ico': 'icon',
};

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

  it('is removed when the file system refuses a write of the export, and the failure reaches the caller', async () => {
    const volume = new Volume();
    const files = createFsFromVolume(volume);
    const instance = new GitFS(false);
    instance.fs = files;
    const course: CourseData = {
      courseTitle: 'Field',
      courseId: 'https://example.org/field',
      courseDescription: 'Navigation',
      blocks: [
        {
          blockName: 'North',
          aus: [
            {
              auName: 'Map',
              dirPath: 'field/map',
              slides: [{ slideTitle: 'Start', filepath: 'field/map/start.md' }],
            },
          ],
        },
      ],
    };
    volume.fromJSON({
      [`${getRepoPath(repo)}/field/RC5.yaml`]: YAML.stringify(course),
      [`${getRepoPath(repo)}/field/map/start.md`]: '# Start',
    });
    // The storage is full when the exporter writes the course manifest.
    const write = files.promises.writeFile.bind(files.promises);
    jest
      .spyOn(files.promises, 'writeFile')
      .mockImplementation(async (file, data, options) => {
        if (String(file).endsWith('/cmi5.xml')) {
          throw Object.assign(new Error('ENOSPC: no space left on device'), {
            code: 'ENOSPC',
          });
        }
        return write(file, data, options);
      });

    const exported = instance.withBuildFolder(async (folder) => {
      // The exporter copies these player assets into each lesson folder.
      for (const [name, text] of Object.entries(player)) {
        await files.promises.writeFile(join(folder, name), text);
      }
      return instance.buildCmi5CourseBlob(repo, 'field', folder);
    });

    await expect(exported).rejects.toThrow('no space left on device');
    expect(await cacheEntries(instance)).toEqual([]);
  });
});
