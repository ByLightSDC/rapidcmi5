import { toCopiedCourse } from './copiedCourse';

/** Counts how often its values are read one after the other. */
class CountedPaths extends Set<string> {
  passes = 0;

  override [Symbol.iterator]() {
    this.passes += 1;
    return super[Symbol.iterator]();
  }
}

it('looks through the files of the copy once for slides that move with it', () => {
  const slides = Array.from({ length: 50 }, (_, slide) => `slide-${slide}.md`);
  const courseText = (folder: string) =>
    [
      'courseTitle: Harbour',
      'blocks:',
      '  - blockName: One',
      '    aus:',
      '      - auName: Lesson',
      `        dirPath: ${folder}/lesson`,
      '        slides:',
      ...slides.flatMap((slide) => [
        `          - slideTitle: ${slide}`,
        `            filepath: ${folder}/lesson/${slide}`,
      ]),
      '',
    ].join('\n');
  const files = new CountedPaths();
  for (const slide of slides) files.add(`copy/lesson/${slide}`);
  files.add('copy/RC5.yaml');
  files.passes = 0;

  const { content } = toCopiedCourse(
    new TextEncoder().encode(courseText('course')),
    { from: 'course', to: 'copy', files, folders: new Set(['copy/lesson']) },
  );

  expect(content).toBe(courseText('copy'));
  expect(files.passes).toBe(1);
});
