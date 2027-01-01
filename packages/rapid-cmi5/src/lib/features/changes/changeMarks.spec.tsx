import { render } from '@testing-library/react';
import { ChangeText, type Change } from './changeMarks';

it.each<[string, Change]>([
  [
    'Title was changed from Nest to Egg',
    { left: 'Nest', right: 'Egg', setting: 'Title' },
  ],
  ['New title', { left: '', right: 'Egg', setting: 'Title' }],
  ['wren is now bold', { left: 'wren', right: 'wren', look: 'is now bold' }],
  [
    'Only the spaces changed in this line',
    { left: 'b = 2', right: '  b = 2', part: 'spaces' },
  ],
  ['New table row', { left: '', right: 'Owl 2', part: 'table row' }],
  [
    'This paragraph was changed',
    { left: 'A wren', right: 'An owl', part: 'paragraph', isSimilar: true },
  ],
])('says "%s"', (words, change) => {
  const { container } = render(<ChangeText change={change} />);
  expect(container.textContent).toBe(words);
});
