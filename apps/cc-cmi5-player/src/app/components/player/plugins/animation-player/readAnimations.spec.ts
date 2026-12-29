import { MdastAnimationVisitor } from './MdastAnimationVisitor';
import { parseFrontmatterAnimations } from './parseFrontmatterAnimations';

// Jest cannot load the whole library, so it gives only the parts in use here.
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual(
    '../../../../../../../../packages/ui/src/lib/cmi5/mdx/animation/parseAnimation',
  ),
  debugLog: () => undefined,
}));

const entry = (id: string, order: string, target: string) =>
  [
    `  - id: ${id}`,
    `    order: ${order}`,
    `    ${target}`,
    '    trigger: onSlideOpen',
    '    duration: 1',
    '    delay: 0',
    '    enabled: true',
  ].join('\n');
const frontmatter = [
  'animations:',
  entry('last', '3', 'directiveId: anim_last\n    targetNodeKey: 7'),
  entry('word', 'later', 'directiveId: anim_word\n    targetNodeKey: "5"'),
  entry('older', '1', 'targetNodeKey: "5"'),
  '  - null',
].join('\n');

describe('Reading the animations of a slide', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, '__slideAnimations');
  });

  it.each([
    [
      'the text of the slide',
      () => parseFrontmatterAnimations(`---\n${frontmatter}\n---\n\nLake`),
    ],
    [
      'the import of the slide',
      () =>
        // The visitor uses only the node.
        Reflect.apply(MdastAnimationVisitor.visitNode, MdastAnimationVisitor, [
          { mdastNode: { type: 'yaml', value: frontmatter } },
        ]),
    ],
  ])(
    'gives only the entries that the player can play from %s',
    (_name, read) => {
      const animations = read();
      expect(animations).toEqual([
        expect.objectContaining({ id: 'last', targetNodeKey: 'anim_last' }),
        expect.objectContaining({ id: 'older', targetNodeKey: '5' }),
      ]);
      expect(Reflect.get(window, '__slideAnimations')).toEqual(animations);
    },
  );
});
