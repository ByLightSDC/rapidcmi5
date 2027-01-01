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
