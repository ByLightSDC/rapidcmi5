import { canTouchFile } from './archivePaths';

describe('canTouchFile', () => {
  const slide = 'coast/introduction/slide-1.md';

  it.each([
    ['the file itself', slide],
    ['a folder above it', 'coast'],
    ['a folder above it with a slash at the end', 'coast/introduction/'],
    ['the project folder', '.'],
    ['an empty path', ''],
    ['another way to write the path', './coast//harbor/../introduction'],
    ['the separator of Windows', 'coast\\introduction\\slide-1.md'],
    ['other capitals', 'Coast/Introduction/SLIDE-1.md'],
    ['a dot at the end', 'coast/introduction./slide-1.md'],
    ['a path out of the project', '../training/coast'],
    ['a path from the root of the disk', '/projects/training/notes.txt'],
    ['a path with a drive', 'C:\\projects\\training\\notes.txt'],
  ])('is true for %s', (_what, changed) => {
    expect(canTouchFile(changed, slide)).toBe(true);
  });

  it('is true for another encoding of an accent', () => {
    expect(canTouchFile('cafe\u0301', 'caf\u00e9/slide-1.md')).toBe(true);
  });

  it.each([undefined, '', '/projects/training/coast/slide-1.md'])(
    'is true when the file is not known in the project: %s',
    (file) => {
      expect(canTouchFile('notes.txt', file)).toBe(true);
    },
  );

  it.each([
    ['a file beside it', 'coast/introduction/slide-10.md'],
    ['a folder with the start of its name', 'coast/intro'],
    ['a file at the top', 'notes.txt'],
    ['a file with its name in another folder', 'slide-1.md'],
  ])('is false for %s', (_what, changed) => {
    expect(canTouchFile(changed, slide)).toBe(false);
  });
});
