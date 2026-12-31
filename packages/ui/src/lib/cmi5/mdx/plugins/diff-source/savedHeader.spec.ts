import { withSavedHeader } from './savedHeader';

const before = '---\ntitle: &t Trip\nname: *t\n---\n\nText';
const saved = '---\ntitle: Trip\nname: Trip\n---\n\nText';

it('gives a text with a later edit of its body the saved header', () => {
  expect(withSavedHeader(`${before} one`, before, saved)).toBe(`${saved} one`);
});

it('leaves out a header that the save left out', () => {
  const list = '---\nanimations: []\n---\n\nText';
  expect(withSavedHeader(`${list} one`, list, '\nText')).toBe('\nText one');
});

it('compares texts with other line ends', () => {
  const windows = before.replaceAll('\n', '\r\n');
  expect(withSavedHeader(before, windows, saved)).toBe(saved);
  expect(withSavedHeader(windows, before, saved)).toBe(saved);
});

it.each([
  ['a later note in the header', before.replace('Trip', 'Trip # Explain')],
  [
    'a header that got longer',
    before.replace('\n---\n\n', '\nday: 1\n---\n\n'),
  ],
  ['no header', 'Text'],
])('keeps a text with %s', (_what, text) => {
  expect(withSavedHeader(text, before, saved)).toBe(text);
});

it('keeps a text when the save wrote another body', () => {
  expect(withSavedHeader(before, before, `${saved} two`)).toBe(before);
});
