import { createFsFromVolume, Volume } from 'memfs';
import { GitFS } from './fileSystem';
import { fsType, getRepoPath } from './repository';

const r = { repoName: 'library', fileSystemType: fsType.inBrowser };
const root = `${getRepoPath(r)}/field`;

const lesson = (folder: string, slides: string[]) => `
courseTitle: Field
courseId: https://example.com/field
blocks:
  - blockName: North
    aus:
      - auName: Map
        dirPath: ${folder}/map
        slides:
${slides
  .map(
    (slide) =>
      `          - { slideTitle: ${slide}, filepath: ${folder}/map/${slide} }`,
  )
  .join('\n')}
`;

function project(courseFile: string) {
  const volume = Volume.fromJSON({
    [`${root}/RC5.yaml`]: courseFile,
    [`${root}/map/start.md`]: '# Start',
    [`${root}/map/notes.txt`]: '# Notes',
    [`${root}/map/spare.txt`]: 'Not a slide',
    [`${root}/map/Assets/tour.mp4`]: 'A long video',
    [`${root}/map/Assets/map.png`]: 'A large image',
  });
  const storage = new GitFS(false);
  storage.fs = createFsFromVolume(volume);
  const read = jest.spyOn(storage.fs.promises, 'readFile');
  const filesRead = () =>
    read.mock.calls.map(([path]) => String(path).slice(root.length + 1)).sort();
  return { storage, filesRead };
}

describe('Reading a course without its media', () => {
  afterEach(() => jest.restoreAllMocks());

  // A copied course can still name the folder that it was copied from.
  it.each(['field', 'original'])(
    'reads only the text files and the slides listed under "%s"',
    async (folder) => {
      const { storage, filesRead } = project(
        lesson(folder, ['start.md', 'notes.txt']),
      );
      const course = await storage.readCourseWithoutMedia(r, 'field');
      expect(filesRead()).toEqual([
        'RC5.yaml',
        'map/notes.txt',
        'map/start.md',
      ]);
      expect(
        course.courseData.blocks[0].aus[0].slides.map((slide) => slide.content),
      ).toEqual(['# Start', '# Notes']);
      expect(course).toEqual(await storage.readCourseForPackage(r, 'field'));
    },
  );

  it('fails as the export does when the course file cannot be parsed', async () => {
    const { storage } = project('blocks: [');
    const messageOf = (error: Error) => error.message;
    const expected = await storage
      .readCourseForPackage(r, 'field')
      .then(() => 'no failure', messageOf);
    expect(expected).not.toBe('no failure');
    await expect(storage.readCourseWithoutMedia(r, 'field')).rejects.toThrow(
      expected,
    );
  });
});
