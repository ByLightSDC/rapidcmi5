import JSZip from 'jszip';
import { createFsFromVolume, Volume } from 'memfs';
import { flattenFolders } from '@rapid-cmi5/cmi5-build-common';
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
  const disk = createFsFromVolume(volume);
  storage.fs = disk;
  const read = jest.spyOn(storage.fs.promises, 'readFile');
  const filesRead = () =>
    read.mock.calls.map(([path]) => String(path).slice(root.length + 1)).sort();
  return { storage, disk, filesRead };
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

  it('reads a slide that is listed by the end of its path', async () => {
    const { storage, filesRead } = project(
      lesson('field', ['start.md', 'notes.txt']).replace(
        /filepath: field\/map\//g,
        'filepath: ',
      ),
    );
    const { courseData } = await storage.readCourseWithoutMedia(r, 'field');
    expect(filesRead()).toEqual(['RC5.yaml', 'map/notes.txt', 'map/start.md']);
    expect(
      courseData.blocks[0].aus[0].slides.map((slide) => slide.content),
    ).toEqual(['# Start', '# Notes']);
  });

  it.each(['field', 'original'])(
    'reads no video whose name ends with that of a slide under "%s"',
    async (folder) => {
      const { storage, disk } = project(lesson(folder, ['start.md', '4']));
      disk.writeFileSync(`${root}/map/4`, '# Four');
      const { promises } = disk;
      const read = promises.readFile.bind(promises);
      jest.restoreAllMocks();
      jest.spyOn(promises, 'readFile').mockImplementation(async (...args) => {
        if (String(args[0]).endsWith('.mp4')) throw Error('Read denied');
        return read(...args);
      });
      const { courseData } = await storage.readCourseWithoutMedia(r, 'field');
      expect(
        courseData.blocks[0].aus[0].slides.map((slide) => slide.content),
      ).toEqual(['# Start', '# Four']);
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

describe('Reading a course with its other files', () => {
  // These bytes are not valid text, so a decoded copy would differ.
  const video = Buffer.from([0, 255, 254, 128, 195, 40, 10]);
  const videoPath = `${root}/map/Assets/tour.mp4`;
  const buildFolder = '/build';
  let storage: GitFS;
  let disk: ReturnType<typeof createFsFromVolume>;
  let filesRead: () => string[];

  beforeEach(() => {
    ({ storage, disk, filesRead } = project(
      lesson('field', ['start.md', 'notes.txt']),
    ));
    disk.writeFileSync(videoPath, video);
    disk.writeFileSync(`${root}/map/GUIDE.MD`, '# Guide');
    disk.mkdirSync(buildFolder);
    disk.writeFileSync(`${buildFolder}/index.html`, '<html></html>');
    disk.writeFileSync(`${buildFolder}/cfg.json`, '{}');
    disk.writeFileSync(`${buildFolder}/favicon.ico`, 'icon');
  });
  afterEach(() => jest.restoreAllMocks());

  const refuseVideo = () => {
    // The spy that lists the reads would otherwise call itself.
    jest.restoreAllMocks();
    const { promises } = disk;
    const read = promises.readFile.bind(promises);
    jest.spyOn(promises, 'readFile').mockImplementation(async (...args) => {
      if (String(args[0]) === videoPath) throw Error('Read denied');
      return read(...args);
    });
  };

  const contents = async () => {
    const tree = await storage.getFolderStructure(root, 'field', true);
    return Object.fromEntries(
      flattenFolders(tree)
        .filter(({ isBranch }) => !isBranch)
        .map(({ id, content }) => [id, content]),
    );
  };

  it('lists every file and gives the text of the course only', async () => {
    // An absent file would equal one without text in a looser comparison.
    expect(await contents()).toStrictEqual({
      'field/RC5.yaml': lesson('field', ['start.md', 'notes.txt']),
      'field/map/Assets/map.png': undefined,
      'field/map/Assets/tour.mp4': undefined,
      'field/map/GUIDE.MD': '# Guide',
      'field/map/notes.txt': '# Notes',
      'field/map/spare.txt': undefined,
      'field/map/start.md': '# Start',
    });
    expect(filesRead()).toEqual([
      'RC5.yaml',
      'map/GUIDE.MD',
      'map/notes.txt',
      'map/start.md',
    ]);
  });

  it('gives the text when a video cannot be read', async () => {
    refuseVideo();
    expect((await contents())['field/map/start.md']).toBe('# Start');
  });

  it('puts the same bytes of a video into the archives', async () => {
    const decode = jest.spyOn(TextDecoder.prototype, 'decode');
    const folder = await storage.generateZip(root, 'field');
    const course = await JSZip.loadAsync(
      await storage.buildCmi5CourseBlob(r, 'field', buildFolder),
    );
    const bytesIn = (zip: JSZip, path: string) =>
      zip.file(path)?.async('nodebuffer');
    expect(await bytesIn(folder, 'field/map/Assets/tour.mp4')).toEqual(video);
    expect(
      await bytesIn(course, 'compiled_course/blocks/field/map/Assets/tour.mp4'),
    ).toEqual(video);
    expect(await bytesIn(folder, 'field/map/spare.txt')).toEqual(
      Buffer.from('Not a slide'),
    );
    const decoded = decode.mock.calls.map(([bytes]) =>
      Buffer.from(bytes as Uint8Array),
    );
    expect(decoded.some((bytes) => bytes.equals(video))).toBe(false);
  });

  it('reads each file once for an archive of the course folder', async () => {
    const zip = await storage.generateZip(root, 'field');
    expect(filesRead()).toEqual([
      'RC5.yaml',
      'map/Assets/map.png',
      'map/Assets/tour.mp4',
      'map/GUIDE.MD',
      'map/notes.txt',
      'map/spare.txt',
      'map/start.md',
    ]);
    expect(await zip.file('field/map/notes.txt')?.async('string')).toBe(
      '# Notes',
    );
  });

  it('makes no package when a video cannot be read', async () => {
    refuseVideo();
    await expect(
      storage.buildCmi5CourseBlob(r, 'field', buildFolder),
    ).rejects.toThrow('Read denied');
  });
});
