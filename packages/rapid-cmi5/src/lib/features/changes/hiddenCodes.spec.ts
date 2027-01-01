import { sharedHidden, writeCodes } from './hiddenCodes';

it.each([
  ['a character that turns the text', 'ab', 'a\u202Eb', 'a[U+202E]b'],
  ['one more of them', 'ab\u200B', 'a\u200Bb\u200B', 'a[U+200B]b[U+200B]'],
  ['one at another place', 'a\u200Bb cd', 'ab c\u200Bd', 'ab c[U+200B]d'],
  ['the joiner that both have', 'x\u200Cy', 'x\u200Cy z', 'x\u200Cy z'],
  [
    'one that the text also has as an entity',
    'a\u202Eb c',
    'a\u202Eb &#x202E;c',
    'a[U+202E]b &#x202E;c',
  ],
])('writes out %s only where it is a change', (_, old, now, shown) => {
  expect(writeCodes(now, sharedHidden(old, now))).toBe(shown);
});

it('leaves the joiners that the words of a language or an emoji need', () => {
  // Words of Persian and Hindi, and a family.
  const text =
    '\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645 \u0915\u094D\u200D\u0937 \u{1F468}\u200D\u{1F469}';
  expect(writeCodes(text)).toBe(text);
  expect(writeCodes('\u06CC\u200C\u200C\u062E a\u200Db \u0915\u200Da')).toBe(
    '\u06CC[U+200C][U+200C]\u062E a[U+200D]b \u0915[U+200D]a',
  );
});
