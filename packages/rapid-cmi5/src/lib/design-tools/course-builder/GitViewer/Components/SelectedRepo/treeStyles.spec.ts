import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(__dirname, file), 'utf8');
const files = read('tree-view.css');
const lessons = read(
  '../../../../rapidcmi5_mdx/drawers/components/lesson-tree.css',
);

/**
 * Returns the background of a row as a browser picks it: the rule with the most
 * classes and states wins, and the later one wins a tie. The DOM of Jest ignores
 * how specific a rule is.
 */
function getBackground(css: string, row: Element) {
  const rules = Array.from(
    css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^}]*)\}/g),
  ).flatMap(([, selectors, body]) => {
    const background = /background:\s*([^;]+);/.exec(body)?.[1];
    return background
      ? selectors.split(',').map((selector) => ({
          // A class stands in for the pointer, which Jest does not have.
          selector: selector.trim().replace(':hover', '.hover'),
          background,
        }))
      : [];
  });
  const count = (selector: string) => selector.match(/[.:]/g)?.length ?? 0;
  return rules
    .filter(({ selector }) => row.matches(selector))
    .sort((a, b) => count(a.selector) - count(b.selector))
    .pop()?.background;
}

function getRow(state: string) {
  document.body.innerHTML = `<div class="directory project-files"><ul class="tree"><li><div class="tree-node ${state}"></div></li></ul></div>`;
  const row = document.querySelector('.tree-node');
  if (!row) throw new Error('The tree has no row');
  return row;
}

describe.each([
  ['first', files + lessons],
  ['last', lessons + files],
])('Project Files with its stylesheet %s', (_order, css) => {
  it.each([
    ['under the pointer', 'hover', 'var(--rc-tint)'],
    ['with the focus', 'tree-node--focused', 'var(--rc-tint)'],
    ['that is selected', 'tree-node--selected', 'var(--rc-selected)'],
    [
      'that is selected and under the pointer',
      'tree-node--selected tree-node--focused hover',
      'var(--rc-selected)',
    ],
  ])('marks the row %s', (_name, state, background) => {
    expect(getBackground(css, getRow(state))).toBe(background);
  });
});
