import { CourseAuSchema, CourseData } from '@rapid-cmi5/cmi5-build-common';
import JSZip from 'jszip';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';

import { fsType } from '../state/store/repoManagerReducer';
import { GitFS } from '../services/storage/fileSystem';
import { GitOperations } from '../services/git/gitOperations';
import {
  getCourseDataInFs,
  renameCourseInFs,
} from '../services/course/useCourseOperationsUtils';

const repo = { repoName: 'atlas', fileSystemType: fsType.inBrowser };
const names = ['North', 'South'];
const folders = ['coast/map', 'valley/trail'];
const texts = ['# Find the inlet', '# Follow the river'];
const buildFolder = '/gitfs/export';

async function exportedSlides(fs: GitFS, path: string) {
  const zip = await JSZip.loadAsync(
    await fs.buildCmi5CourseBlob(repo, path, buildFolder),
  );
  const xml = await zip.file('cmi5.xml')?.async('string');
  if (!xml) throw new Error('Missing course manifest');
  const manifest = new DOMParser().parseFromString(xml, 'application/xml');
  const urls = Array.from(manifest.querySelectorAll('au > url'));
  expect(urls).toHaveLength(2);
  return Promise.all(
    urls.map(async (url) => {
      const launch = url.textContent;
      if (!launch || !zip.file(launch))
        throw new Error('Missing lesson launch page');
      const json = await zip
        .file(launch.replace(/index\.html$/, 'config.json'))
        ?.async('string');
      if (!json) throw new Error('Missing lesson configuration');
      return CourseAuSchema.parse(JSON.parse(json)).slides[0].content;
    }),
  );
}

async function rename(title: string, path: string) {
  const fs = new GitFS();
  const volume = new Volume();
  fs.fs = createFsFromVolume(volume);
  await new GitOperations(fs).initGitRepo(repo);

  // The exporter copies these player assets into each lesson folder.
  volume.fromJSON({
    [`${buildFolder}/index.html`]: '<html></html>',
    [`${buildFolder}/cfg.json`]: '{}',
    [`${buildFolder}/favicon.ico`]: 'icon',
  });
  const course: CourseData = {
    courseTitle: 'Field',
    courseId: 'https://example.org/field',
    courseDescription: 'Navigation',
    blocks: names.map((blockName, i) => {
      const dirPath = `field/${folders[i]}`;
      return {
        blockName,
        aus: [
          {
            auName: i === 0 ? 'Map' : 'Trail',
            dirPath,
            slides: [
              { slideTitle: 'Start', filepath: `${dirPath}/pages/start.md` },
            ],
          },
        ],
      };
    }),
  };
  await fs.createFile(repo, 'field/RC5.yaml', YAML.stringify(course));
  for (const [i, block] of course.blocks.entries()) {
    await fs.createFile(repo, block.aus[0].slides[0].filepath, texts[i]);
  }
  expect(await exportedSlides(fs, 'field')).toEqual(texts);
  const project = { r: repo, fsInstance: fs };
  await renameCourseInFs({
    ...project,
    oldCoursePath: 'field',
    newCourseTitle: title,
  });
  const saved = await getCourseDataInFs({ ...project, coursePath: path });
  if (!saved) throw new Error('Cannot reopen the renamed course');
  expect(saved.courseTitle).toBe(title);
  expect(saved.blocks).toHaveLength(2);
  const lessons = saved.blocks.map((block) => block.aus[0]);
  return {
    names: saved.blocks.map((block) => block.blockName),
    folders: lessons.map((lesson) => lesson.dirPath),
    files: lessons.map((lesson) => lesson.slides[0].filepath),
    exportSlides: () => exportedSlides(fs, path),
  };
}

it('keeps both lessons playable when only the title capitalization changes', async () => {
  const saved = await rename('FIELD', 'field');
  expect(saved.names).toEqual(names);
  expect(saved.folders).toEqual(folders.map((folder) => `field/${folder}`));
  expect(saved.files).toEqual(
    folders.map((folder) => `field/${folder}/pages/start.md`),
  );
  expect(await saved.exportSlides()).toEqual(texts);
});

describe('renaming a course folder', () => {
  const expectedFolders = folders.map((folder) => `journey/${folder}`);
  const expectedFiles = expectedFolders.map(
    (folder) => `${folder}/pages/start.md`,
  );
  let saved: Awaited<ReturnType<typeof rename>>;

  beforeEach(async () => {
    saved = await rename('Journey', 'journey');
  });

  // Renaming the course replaces both block names with the folder name.
  it.failing('preserves the two block names', () => {
    expect(saved.names).toEqual(names);
  });

  // The author loses the parent folders in the saved lesson paths.
  it.failing('preserves the lesson folders under the new root', () => {
    expect(saved.folders).toEqual(expectedFolders);
  });

  // The saved slide references no longer point to the author's nested files.
  it.failing('keeps the slide references in their original subfolders', () => {
    expect(saved.files).toEqual(expectedFiles);
  });

  describe('exporting the renamed course', () => {
    let result: PromiseSettledResult<(string | undefined)[]>;
    beforeEach(async () => {
      [result] = await Promise.allSettled([saved.exportSlides()]);
      if (result.status === 'rejected') {
        expect(result.reason).toHaveProperty(
          'message',
          'No slide file was found in the course folder "journey", so the course cannot be exported. ' +
            'Check the slide paths in RC5.yaml.',
        );
      }
    });

    // The author cannot export the course, because its saved paths lead to no slide.
    it.failing('exports the original slide text at each launch URL', () => {
      expect(result).toEqual({ status: 'fulfilled', value: texts });
    });
  });
});
