import { createFsFromVolume, Volume } from 'memfs';
import JSZip from 'jszip';
import { basename, join } from 'path-browserify';

import { CourseData } from '@rapid-cmi5/cmi5-build-common';
import YAML from 'yaml';

import { BUILD_CACHE_ROOT } from './buildCache';
import { getRepoPath, GitFS } from './fileSystem';
import { fsType } from './repository';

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

  it.each(['missing', 'broken', 'incomplete', 'offline', 'damaged'])(
    'explains how to retry when the player is %s',
    async (failure) => {
      const instance = createInstance();
      const zip = new JSZip();
      for (const [file, body] of Object.entries(player)) {
        if (failure !== 'incomplete' || file !== 'index.html')
          zip.file(file, body);
      }
      const bytes =
        failure === 'broken'
          ? new ArrayBuffer(2)
          : await zip.generateAsync({ type: 'arraybuffer' });
      if (failure === 'damaged') {
        const data = new Uint8Array(bytes);
        // The time in the head of the file can hold the sign as well.
        const [sign, letter] = Buffer.from('<h');
        const at = data.findIndex(
          (byte, index) => byte === sign && data[index + 1] === letter,
        );
        data[at] = '>'.charCodeAt(0);
      }
      const blob = new Blob([bytes]);
      blob.arrayBuffer = async () => bytes;
      const read = jest.fn(async () => blob);
      const download = async () => {
        if (failure === 'offline') throw new TypeError('Failed to fetch');
        return { ok: failure !== 'missing', blob: read };
      };
      await expect(
        instance.withBuildFolder((folder) =>
          instance.downloadCmi5PlayerIfNeeded(download, folder),
        ),
      ).rejects.toEqual(
        new Error(
          'The course player could not be loaded. Reload RapidCMI5 and try exporting again.',
        ),
      );
      if (failure === 'missing') expect(read).not.toHaveBeenCalled();
      expect(await cacheEntries(instance)).toEqual([]);
    },
  );

  it.each([
    ['ENOSPC', 'Free some space, then try again.'],
    ['EACCES', 'the browser refused access'],
    ['EIO', 'The player files could not be written.'],
  ])('reports a refused player file write for %s', async (code, reason) => {
    const instance = createInstance();
    const zip = new JSZip();
    for (const [name, body] of Object.entries(player)) zip.file(name, body);
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });
    const blob = new Blob([bytes]);
    blob.arrayBuffer = async () => bytes;
    const download = async () => ({ blob: async () => blob });
    await expect(
      instance.withBuildFolder((folder) => {
        jest
          .spyOn(instance.fs.promises, 'writeFile')
          .mockRejectedValueOnce(
            Object.assign(new Error('Internal write error'), { code }),
          );
        return instance.downloadCmi5PlayerIfNeeded(download, folder);
      }),
    ).rejects.toThrow(reason);
    expect(await cacheEntries(instance)).toEqual([]);
  });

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

  /** A project with one course in memory, as the browser storage holds it. */
  function courseProject() {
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
    return { instance, files };
  }

  /** Exports the course in a build folder and returns that folder and the package. */
  function exportCourse({ instance, files }: ReturnType<typeof courseProject>) {
    return instance.withBuildFolder(async (folder) => {
      // The exporter copies these player assets into each lesson folder.
      for (const [name, text] of Object.entries(player)) {
        await files.promises.writeFile(join(folder, name), text);
      }
      const blob = await instance.buildCmi5CourseBlob(repo, 'field', folder);
      return { folder, blob };
    });
  }

  it('is removed when the file system refuses a write of the export, and the failure reaches the caller', async () => {
    const project = courseProject();
    const { files } = project;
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

    await expect(exportCourse(project)).rejects.toThrow(
      'no space left on device',
    );
    expect(await cacheEntries(project.instance)).toEqual([]);
  });

  it('gets a valid name and the export completes where crypto.randomUUID is missing', async () => {
    // Browsers expose crypto.randomUUID only in secure contexts, so a page
    // served over plain HTTP has crypto without it.
    const secure = globalThis.crypto;
    Object.defineProperty(globalThis, 'crypto', {
      value: { getRandomValues: secure.getRandomValues.bind(secure) },
      configurable: true,
    });
    try {
      const project = courseProject();

      const { folder, blob } = await exportCourse(project);

      expect(basename(folder)).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      const archive = await JSZip.loadAsync(blob);
      expect(await archive.file('cmi5.xml')?.async('string')).toContain(
        '<course id="https://example.org/field">',
      );
      expect(await cacheEntries(project.instance)).toEqual([]);
    } finally {
      Object.defineProperty(globalThis, 'crypto', {
        value: secure,
        configurable: true,
      });
    }
  });
});
