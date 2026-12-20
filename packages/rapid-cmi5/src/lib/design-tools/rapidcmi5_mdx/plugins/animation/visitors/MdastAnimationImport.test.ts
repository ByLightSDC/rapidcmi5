import { parseAnimationsFromFrontmatter } from './MdastAnimationImport';

const entry = (id: string, order: number) => `  - id: ${id}
    order: ${order}
    directiveId: anim_${id}
    trigger: onSlideOpen
    duration: 0.5
    delay: 0
    enabled: true
`;

const slide = (badItem: string) =>
  `---\nanimations:\n${entry('first', 1)}${badItem}${entry('second', 2)}---\n\n# Slide\n`;

describe('parseAnimationsFromFrontmatter', () => {
  it.each([
    ['a blank item', '  -\n'],
    ['a plain text item', '  - not an animation\n'],
    ['an item without the required fields', '  - id: incomplete\n'],
  ])('skips %s and keeps the valid animations', (_name, badItem) => {
    const animations = parseAnimationsFromFrontmatter(slide(badItem));

    expect(animations.map(({ id, directiveId }) => [id, directiveId])).toEqual([
      ['first', 'anim_first'],
      ['second', 'anim_second'],
    ]);
  });
});
