import { CourseData, generateBlockId } from '@rapid-cmi5/cmi5-build-common';
import JSZip from 'jszip';
import { createFsFromVolume, Volume } from 'memfs';
import YAML from 'yaml';
import { fsType } from '../redux/repoManagerReducer';
import { GitFS } from '../design-tools/course-builder/GitViewer/utils/fileSystem';
import { GitOperations } from '../design-tools/course-builder/GitViewer/utils/gitOperations';
import { getCourseDataInFs } from '../design-tools/course-builder/GitViewer/utils/useCourseOperationsUtils';

const courseId = 'https://example.com/training';

async function importBlocks(blockNames: string[]) {
  // The test encoder returns bytes from a different realm that memfs would store as text.
  const { encode } = TextEncoder.prototype;
  jest.spyOn(TextEncoder.prototype, 'encode').mockImplementation(function (
    this: TextEncoder,
    text,
  ) {
    return Uint8Array.from(encode.call(this, text));
  });

  const r = { repoName: 'library', fileSystemType: fsType.inBrowser };
  const fsInstance = new GitFS();
  fsInstance.fs = createFsFromVolume(new Volume());
  await new GitOperations(fsInstance).initGitRepo(r);

  const zip = new JSZip();
  const original: CourseData = {
    courseId: 'https://example.com/original',
    courseTitle: 'Original',
    courseDescription: '',
    rc5Version: '0.0.1',
    blocks: blockNames.map((blockName) => {
      const dirPath = `original/${blockName}/intro`;
      const filepath = `${dirPath}/start.md`;
      zip.file(`compiled_course/blocks/${filepath}`, `# ${blockName}`);
      return {
        blockName,
        aus: [
          {
            auName: 'Introduction',
            dirPath,
            slides: [{ slideTitle: 'Start', filepath }],
          },
        ],
      };
    }),
  };
  zip.file(
    'compiled_course/blocks/original/RC5.yaml',
    YAML.stringify(original),
  );
  await fsInstance.importCmi5CourseZip(zip, r, 'training', '', courseId);
  const reopened = await getCourseDataInFs({
    r,
    fsInstance,
    coursePath: 'training',
  });
  if (!reopened) throw new Error('Could not reopen the imported course.');
  expect(reopened.courseId).toBe(courseId);
  expect(
    reopened.blocks.map((block) => block.aus[0].slides[0].content),
  ).toEqual(blockNames.map((name) => `# ${name}`));
  return reopened.blocks.map(({ blockName }) =>
    generateBlockId({ courseId, blockName }),
  );
}

afterEach(() => jest.restoreAllMocks());

it('keeps the block ID when a single block matches the new course name', async () => {
  expect(await importBlocks(['training'])).toEqual([`${courseId}/training`]);
});

describe('Lessons with the same name in separate blocks', () => {
  let importedIds: string[];

  beforeEach(async () => {
    importedIds = await importBlocks(['Basics', 'Practice']);
  });

  // The author loses distinct block IDs when two lessons share a name.
  it.failing('keeps the original block IDs under the new course ID', () => {
    expect(importedIds).toEqual([`${courseId}/basics`, `${courseId}/practice`]);
  });
});
