import { describe, expect, it, vi } from 'vitest';
import { CourseData } from '../types';
import { FolderStruct, generateCourseFromNav } from './courseCreator';

function fileOf(id: string): FolderStruct {
  return {
    id,
    name: id.slice(id.lastIndexOf('/') + 1),
    isBranch: false,
    content: `# Text of ${id}`,
  };
}

/** Returns the text that each slide path gets from the given files. */
function textsOf(slidePaths: string[], fileIds: string[]) {
  const course: CourseData = {
    courseTitle: 'Lab',
    courseId: 'https://example.test/lab',
    blocks: [
      {
        blockName: 'Lab',
        aus: slidePaths.map((filepath) => ({
          auName: filepath,
          dirPath: 'lab/intro',
          slides: [{ slideTitle: filepath, filepath }],
        })),
      },
    ],
  };
  return generateCourseFromNav(fileIds.map(fileOf), course).blocks[0].aus.map(
    (au) => au.slides[0].content,
  );
}

describe('generateCourseFromNav', () => {
  it.each([
    ['individual', 'scenario', { rangeosScenarioUUID: 'lab-one' }],
    ['team', 'consoles', { teamSSOEnabled: true }],
  ])(
    'keeps the %s lab of a lesson when a later slide has no readable text',
    (_kind, name, expected) => {
      vi.spyOn(console, 'warn').mockReturnValue(undefined);
      const lab = { uuid: 'lab-one', name: 'Lab one' };
      const course: CourseData = {
        courseTitle: 'Lab',
        courseId: 'https://example.test/lab',
        blocks: [
          {
            blockName: 'Lab',
            aus: [
              {
                auName: 'Intro',
                dirPath: 'lab/intro',
                slides: ['lab.md', 'missing.md'].map((file) => ({
                  slideTitle: file,
                  filepath: `lab/intro/${file}`,
                  // An empty line in RC5.yaml is read as null.
                  ...JSON.parse('{"content":null}'),
                })),
              },
            ],
          },
        ],
      };
      const files = [
        {
          ...fileOf('lab/intro/lab.md'),
          content: `:::${name}\n\`\`\`json\n${JSON.stringify(lab)}\n\`\`\`\n:::`,
        },
      ];

      expect(
        generateCourseFromNav(files, course).blocks[0].aus[0],
      ).toMatchObject(expected);
      vi.restoreAllMocks();
    },
  );

  it('gives each slide its own text when one path ends with another', () => {
    const paths = ['lab/a-lab/intro/slide-1.md', 'lab/intro/slide-1.md'];

    expect(textsOf(paths, paths)).toEqual([
      '# Text of lab/a-lab/intro/slide-1.md',
      '# Text of lab/intro/slide-1.md',
    ]);
  });

  it('leaves a missing slide empty when another slide has a path with that ending', () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    const other = 'lab/a-lab/intro/slide-1.md';
    const missing = 'lab/intro/slide-1.md';

    const texts = textsOf([other, missing], [other]);
    const messages = warn.mock.calls.flat();
    warn.mockRestore();

    expect(texts).toEqual([`# Text of ${other}`, undefined]);
    expect(messages).toEqual([
      `The slide file "${missing}" was not found in the course folder. The slide "${missing}" is empty.`,
    ]);
  });

  it.each(['123', 'true', '["lab/intro/slide-1.md"]', '{"a":1}', 'null'])(
    'leaves a slide with the path %s empty and fills the others',
    (invalidPath) => {
      const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
      const path = 'lab/intro/slide-1.md';

      const texts = textsOf([JSON.parse(invalidPath), path], [path]);
      const messages = warn.mock.calls.flat();
      warn.mockRestore();

      expect(texts).toEqual([undefined, '# Text of lab/intro/slide-1.md']);
      expect(messages).toEqual([
        expect.stringMatching(/^A slide in RC5\.yaml has no file path\. /),
      ]);
    },
  );

  it('finds a slide by its ending in a folder such as my-media', () => {
    expect(
      textsOf(['media/intro/slide-1.md'], ['my-media/intro/slide-1.md']),
    ).toEqual(['# Text of my-media/intro/slide-1.md']);
  });

  it.each([
    'lab/intro/./slide-1.md',
    'lab/intro//slide-1.md',
    './lab/intro/slide-1.md',
    './/lab/././intro/.//slide-1.md',
  ])('finds the slide with the path %s and keeps that path', (filepath) => {
    const slides = [{ slideTitle: 'One', filepath }];
    const course = {
      blocks: [{ aus: [{ dirPath: 'lab/intro', slides }] }],
    } as unknown as CourseData;

    generateCourseFromNav([fileOf('lab/intro/slide-1.md')], course);

    expect(slides).toEqual([
      {
        slideTitle: 'One',
        filepath,
        content: '# Text of lab/intro/slide-1.md',
      },
    ]);
  });

  it('gives no slide the file that another slide names with a longer spelling', () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    const other = 'lab/a-lab/intro/slide-1.md';

    const texts = textsOf([`./${other}`, 'lab/intro/slide-1.md'], [other]);
    warn.mockRestore();

    expect(texts).toEqual([`# Text of ${other}`, undefined]);
  });

  it.each(['./', '/', '../lab/intro/slide-1.md', 'lab/../intro/slide-1.md'])(
    'gives the path %s no file',
    (filepath) => {
      const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);

      expect(textsOf([filepath], ['lab/intro/slide-1.md'])).toEqual([
        undefined,
      ]);
      warn.mockRestore();
    },
  );

  it('prefers the file in the course folder over a copy deeper in it', () => {
    expect(
      textsOf(
        ['intro/slide-1.md'],
        [
          'lab/archive/intro/slide-1.md',
          'lab/intro/slide-1.md',
          'lab/RC5.yaml',
        ],
      ),
    ).toEqual(['# Text of lab/intro/slide-1.md']);
  });

  it('gives a slide with a short path no file that another slide names in full', () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    const full = 'lab/intro/slide-1.md';

    const texts = textsOf(['intro/slide-1.md', full], [full, 'lab/RC5.yaml']);
    warn.mockRestore();

    expect(texts).toEqual([undefined, `# Text of ${full}`]);
  });

  it('gives a slide without a path no text of another file', () => {
    const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);
    const path = 'lab/intro/slide-1.md';

    const texts = textsOf(['', ' ', path], ['lab/RC5.yaml', path]);
    const messages = warn.mock.calls.flat();
    warn.mockRestore();

    expect(texts).toEqual([
      undefined,
      undefined,
      '# Text of lab/intro/slide-1.md',
    ]);
    expect(messages).toEqual([
      'A slide in RC5.yaml has no file path. The slide "" is empty.',
      'A slide in RC5.yaml has no file path. The slide " " is empty.',
    ]);
  });

  describe('with a slide file that has no content', () => {
    const path = 'lab/intro/slide-1.txt';
    const textOf = (part: Partial<FolderStruct>, filepath: unknown = path) => {
      const slides = [{ slideTitle: 'One', filepath: filepath as string }];
      const course: CourseData = {
        courseTitle: 'Lab',
        courseId: 'https://example.test/lab',
        blocks: [
          {
            blockName: 'Lab',
            aus: [{ auName: 'Intro', dirPath: 'lab/intro', slides }],
          },
        ],
      };
      const file = { ...fileOf(path), content: undefined, ...part };
      return generateCourseFromNav([file], course).blocks[0].aus[0].slides[0]
        .content;
    };

    it('refuses the course and names the file, because it was not read', () => {
      const log = vi.spyOn(console, 'error').mockReturnValue(undefined);

      expect(() => textOf({})).toThrow(
        'The slide file "lab/intro/slide-1.txt" could not be read.',
      );
      log.mockRestore();
    });

    it.each([
      ['an empty text', ''],
      ['no bytes', new Uint8Array()],
    ])('opens a slide of which the file has %s', (_name, content) => {
      expect(textOf({ content })).toBe('');
    });

    it('opens a slide of which the file is a link', () => {
      expect(textOf({ isLink: true })).toBe('');
    });

    it('opens a slide with the path of a folder', () => {
      expect(textOf({ isBranch: true, children: [] })).toBe('');
    });

    it.each(['lab/intro/gone.md', '', ' ', 7, null])(
      'opens a slide with the path %j, which has no file',
      (filepath) => {
        const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined);

        expect(textOf({}, filepath)).toBeUndefined();
        warn.mockRestore();
      },
    );
  });
});
