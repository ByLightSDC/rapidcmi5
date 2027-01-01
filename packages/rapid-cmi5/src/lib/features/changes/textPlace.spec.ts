import { findTextPlace } from '../../design-tools/rapidcmi5_mdx/editors/useSlideCursor';
import { placeOfChange } from './textPlace';

const page = (html: string) => {
  const root = document.createElement('div');
  root.innerHTML = html;
  return root;
};
const added = (words: string) =>
  `<mark data-change="0"><span data-spoken>Added </span>${words}</mark>`;
const removed = (words: string) =>
  `<del data-change="0"><span data-spoken>Removed </span>${words}</del>`;

it.each([
  [
    'a new word',
    `<p>See the ${removed('wren')} ${added('robin')} fly.</p>`,
    '<p>See the robin fly.</p>',
    'robin fly.',
  ],
  [
    'the place of a removed word',
    `<p>See the ${removed('small ')}wren fly.</p>`,
    '<p>See the wren fly.</p>',
    'wren fly.',
  ],
  [
    'the second of two equal words',
    `<p>An owl sleeps.</p><p>An ${added('owl')} wakes up.</p>`,
    '<p>An owl sleeps.</p><p>An owl wakes up.</p>',
    'owl wakes up.',
  ],
  [
    'the start of a moved paragraph',
    '<p>The wren sings.</p><div data-change-line="moved"><p>Owls sleep. <span data-spoken data-change="0">Moved up</span></p></div>',
    '<p>The wren sings.</p><p>Owls sleep.</p>',
    'Owls sleep.',
  ],
  [
    'a word below the name of its tab',
    `<strong>Nests</strong><p>A nest needs ${added('grass')}.</p>`,
    '<button>Nests</button><p>A nest needs grass.</p>',
    'grass.',
  ],
  [
    'a word between signs that the editor shows in another way',
    `<p>☑ Feed the ${added('swan')} twice.</p>`,
    '<ul><li>Feed the <b>swan</b> twice.</li></ul>',
    'swan',
  ],
])('finds %s in the editor', (_, compared, editor, rest) => {
  const view = page(compared);
  const marks = view.querySelectorAll('[data-change]');
  const found = findTextPlace(
    page(editor),
    placeOfChange(view, marks[marks.length - 1]),
  );
  expect(found?.node.textContent?.slice(found.offset)).toBe(rest);
});

it('finds no place for text that the editor does not show', () => {
  const view = page(`<p>See the ${added('robin')} fly.</p>`);
  const place = placeOfChange(view, view.querySelectorAll('mark')[0]);
  expect(findTextPlace(page('<p>Good morning</p>'), place)).toBeNull();
});
