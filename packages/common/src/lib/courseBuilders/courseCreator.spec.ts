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
});
