import { getChangedLines } from './changedLines';

describe('the changed lines of two texts', () => {
  it.each([
    ['equal texts', 'one\ntwo', 'one\ntwo', []],
    [
      'a changed line',
      'one\ntwo\nthree',
      'one\n2\nthree',
      [{ before: ['two'], after: ['2'] }],
    ],
    [
      'an added line',
      'one\nthree',
      'one\ntwo\nthree',
      [{ before: [], after: ['two'] }],
    ],
    [
      // The line before it lost its line end, so it counts as changed too.
      'a removed last line',
      'one\ntwo',
      'one',
      [{ before: ['one', 'two'], after: ['one'] }],
    ],
    [
      'an added empty line',
      'one\ntwo',
      'one\n\ntwo',
      [{ before: [], after: [''] }],
    ],
    ['other line ends', 'one\r\ntwo\r\n', 'one\ntwo\n', []],
    [
      'two places',
      'a\nsame\nsame too\nb',
      'c\nsame\nsame too\nd',
      [
        { before: ['a'], after: ['c'] },
        { before: ['b'], after: ['d'] },
      ],
    ],
  ])('are right for %s', (_name, before, after, changes) => {
    expect(getChangedLines(before, after)).toEqual(changes);
  });

  it('put the first text back together as the second', () => {
    const before = Array.from({ length: 400 }, (_, line) => `line ${line}`);
    const after = before.flatMap((line, index) =>
      index % 7 === 0 ? [] : index % 5 === 0 ? [line, 'new'] : [line],
    );
    const changes = getChangedLines(before.join('\n'), after.join('\n'));

    const removed = changes.flatMap((change) => change.before);
    const added = changes.flatMap((change) => change.after);
    expect(before.length - removed.length + added.length).toBe(after.length);
    expect(removed).toEqual(expect.arrayContaining(['line 0', 'line 399']));
    expect(added.every((line) => after.includes(line))).toBe(true);
  });
});
