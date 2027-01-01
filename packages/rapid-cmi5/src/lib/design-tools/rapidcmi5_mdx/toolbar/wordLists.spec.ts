import { wordLists } from './wordLists';

const item = (label: string, text: string, level = 1) =>
  `<p class="MsoListParagraph" style="mso-list:l0 level${level} lfo1">` +
  `<span style="mso-list:Ignore">${label}<span>&nbsp;&nbsp;</span></span>${text}</p>`;

it.each([
  [
    'bullets and numbers of several levels',
    item('1.', '<b>One</b>') +
      item('a.', 'First', 2) +
      item('b.', 'Second', 2) +
      item('i.', 'Deep', 3) +
      item('2.', 'Two') +
      item('o', 'Point', 2),
    '<ol><li><b>One</b><ol><li>First</li><li>Second<ol><li>Deep</li></ol></li></ol></li>' +
      '<li>Two<ul><li>Point</li></ul></li></ol>',
  ],
  [
    'a list beside one that goes on after a paragraph',
    item('1.', 'One') + '<p>Look.</p>' + item('2.', 'Two'),
    '<ol><li>One</li></ol><p>Look.</p>' + item('2.', 'Two'),
  ],
])('turns %s from Word into lists', (_name, html, lists) => {
  expect(wordLists(html)).toBe(lists);
});

it.each([
  ['starts at three', item('3.', 'Three') + item('4.', 'Four')],
  ['has letters', item('a)', 'One') + item('b)', 'Two')],
  ['has numbers of two levels', item('1.1.', 'One') + item('1.2.', 'Two')],
  ['has words', item('Step 1:', 'One')],
  ['is in a table', `<table><tr><td>${item('1.', 'One')}</td></tr></table>`],
])('leaves a list that %s as text with its labels', (_name, html) => {
  expect(wordLists(html)).toBeUndefined();
});
