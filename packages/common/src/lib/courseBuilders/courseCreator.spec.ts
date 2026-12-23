import { describe, expect, it } from 'vitest';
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
          dirPath: filepath.slice(0, filepath.lastIndexOf('/')),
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

  it('finds a slide by its ending in a folder such as my-media', () => {
    expect(
      textsOf(['media/intro/slide-1.md'], ['my-media/intro/slide-1.md']),
    ).toEqual(['# Text of my-media/intro/slide-1.md']);
  });
});
