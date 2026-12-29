import { AnimationTrigger, EntranceEffect } from '@rapid-cmi5/ui';
import {
  injectAnimationsIntoFrontmatter,
  writeOutFrontmatter,
} from './LexicalAnimationExport';
import { parseAnimationsFromFrontmatter } from './MdastAnimationImport';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  debugLog: jest.fn(),
}));

describe('animation frontmatter', () => {
  it('round trips directive animations without losing other slide data', () => {
    const slide = '---\ntitle: Introduction\n---\nSlide text';
    const animation = {
      id: 'first',
      directiveId: 'fadeIn_1',
      targetNodeKey: '',
      order: 0,
      enabled: true,
      duration: 0.5,
      delay: 0,
      trigger: AnimationTrigger.ON_SLIDE_OPEN,
      entranceEffect: EntranceEffect.FADE_IN,
    };
    const saved = injectAnimationsIntoFrontmatter(slide, [animation]);
    expect(parseAnimationsFromFrontmatter(saved)).toEqual([animation]);
    expect(injectAnimationsIntoFrontmatter(saved, [])).toEqual(slide);
  });

  it('keeps legacy node targets when neighboring entries are malformed', () => {
    const slide = `---
animations:
  - null
  - id: incomplete
  - id: legacy
    order: 1
    targetNodeKey: "12"
    stableId: "image:0:aa11bb22"
    trigger: afterDelay
    duration: 1
    delay: 0
    enabled: false
---
Slide text`;
    expect(parseAnimationsFromFrontmatter(slide)).toEqual([
      expect.objectContaining({
        id: 'legacy',
        targetNodeKey: '12',
        stableId: 'image:0:aa11bb22',
        trigger: AnimationTrigger.AFTER_DELAY,
        enabled: false,
      }),
    ]);
  });
});

describe('changed animation settings', () => {
  const entry = (name: string, order: string, more = '') =>
    `  - id: ${name}
    order: ${order}
    targetNodeKey: "${name.charCodeAt(0)}"
    directiveId: anim_${name}
    trigger: onSlideOpen
    duration: 1
    delay: 0
    enabled: true${more}`;
  const slideWith = (...entries: string[]) =>
    `---\ntitle: Trip\nanimations:\n${entries.join('\n')}\n---\nSlide text`;
  const change = (slide: string, changes: object[]) =>
    injectAnimationsIntoFrontmatter(
      slide,
      parseAnimationsFromFrontmatter(slide).map((animation, index) => ({
        ...animation,
        ...changes[index],
      })),
    );

  it.each([
    ['a word as order', entry('b', 'later')],
    ['a quoted number as order', entry('b', '"2"')],
    ['a duration with a unit', entry('b', '2').replace('n: 1', 'n: 1s')],
    ['no enabled field', entry('b', '2').replace('\n    enabled: true', '')],
    ['an unknown trigger', entry('b', '2').replace('onSlideOpen', 'onClick')],
  ])('keeps an entry with %s in its place', (_name, other) => {
    const slide = slideWith(entry('a', '1'), other, entry('c', '3'));
    expect(change(slide, [{ duration: 5 }])).toBe(
      slide.replace('duration: 1', 'duration: 5'),
    );
  });

  it('keeps unknown names, other fields and comments of a changed entry', () => {
    const more =
      '\n    entranceEffect: zoomIn\n    exitEffect: spinOut\n    direction: diagonal\n    note: from another tool # kept';
    const slide = slideWith(entry('a', '1', more), entry('b', '2'));
    expect(change(slide, [{ duration: 5 }])).toBe(
      slide.replace('duration: 1', 'duration: 5'),
    );
    expect(change(slide, [{ entranceEffect: 'fadeIn' }])).toBe(
      slide.replace('zoomIn', 'fadeIn'),
    );
  });

  it.each([
    ['no entry can be read', slideWith(entry('a', 'first'))],
    ['the list is no list', '---\nanimations:\n  first: fadeIn\n---\nText'],
    ['the frontmatter is only text', '---\nTrip\n---\nText'],
    ['the frontmatter cannot be read', '---\ntitle: "Trip\n---\nText'],
  ])('returns the same text without animations when %s', (_name, slide) => {
    jest.spyOn(console, 'error').mockImplementation();
    expect(injectAnimationsIntoFrontmatter(slide, [])).toBe(slide);
  });

  it('moves the readable entries around one that cannot be read', () => {
    const [a, b, c] = [entry('a', '1'), entry('b', 'later'), entry('c', '2')];
    const slide = slideWith(a, b, c);
    const [first, last] = parseAnimationsFromFrontmatter(slide);
    expect(
      injectAnimationsIntoFrontmatter(slide, [
        { ...last, order: 1 },
        { ...first, order: 2 },
      ]),
    ).toBe(slideWith(entry('c', '1'), b, entry('a', '2')));
  });

  it('adds an entry at the end and removes only the one that is gone', () => {
    const slide = slideWith(entry('a', '1'), entry('b', 'later'));
    const [first] = parseAnimationsFromFrontmatter(slide);
    const added = injectAnimationsIntoFrontmatter(slide, [
      first,
      { ...first, id: 'c', targetNodeKey: '99', directiveId: 'anim_c' },
    ]);
    expect(added).toBe(
      slideWith(entry('a', '1'), entry('b', 'later'), entry('c', '1')),
    );
    expect(injectAnimationsIntoFrontmatter(slide, [])).toBe(
      slideWith(entry('b', 'later')),
    );
  });

  it.each([
    ['directive', (text: string) => text],
    [
      'node key',
      (text: string) => text.replace(/\n {4}directiveId: anim_\w/, ''),
    ],
  ])('moves entries with one id together with their %s', (_name, older) => {
    const one = (name: string, order: string) =>
      older(entry(name, order, `\n    note: from ${name} # kept with ${name}`))
        // Both entries have the id that the first one had when it was copied.
        .replace(`id: ${name}`, 'id: a');
    const slide = slideWith(one('a', '1'), one('b', '2'));
    const [first, last] = parseAnimationsFromFrontmatter(slide);
    expect(
      injectAnimationsIntoFrontmatter(slide, [
        { ...last, order: 1 },
        { ...first, order: 2 },
      ]),
    ).toBe(slideWith(one('b', '1'), one('a', '2')));
  });

  it('removes the one of two entries with one id whose directive is gone', () => {
    const copy = entry('b', '2', '\n    note: kept').replace('id: b', 'id: a');
    const slide = slideWith(entry('a', '1'), copy);
    const [, last] = parseAnimationsFromFrontmatter(slide);
    expect(injectAnimationsIntoFrontmatter(slide, [last])).toBe(
      slideWith(copy),
    );
  });

  it('keeps the node key of an older entry without a directive', () => {
    const slide = slideWith(
      entry('a', '1').replace('\n    directiveId: anim_a', ''),
    );
    expect(change(slide, [{ targetNodeKey: '7' }])).toBe(slide);
  });

  it('leaves out only an empty entry, which holds no settings', () => {
    const others = ['  - false', '  - 0', '  - ""'];
    const slide = slideWith(entry('a', '1'), '  - null', ...others);
    expect(change(slide, [])).toBe(slideWith(entry('a', '1'), ...others));
  });

  it('changes an entry without the one that it is a reference to', () => {
    const slide = slideWith(
      entry('a', '1').replace('- id', '- &one\n    id'),
      '  - *one',
    );
    expect(change(slide, [])).toBe(slide);
    expect(change(slide, [{}, { duration: 5 }])).toBe(
      slideWith(
        entry('a', '1'),
        entry('a', '1').replace('duration: 1', 'duration: 5'),
      ),
    );
  });
});

describe('a frontmatter that is written out for the editor', () => {
  const list = (target = '    directiveId: anim_a\n') => `animations:
  - id: a
    order: 1
    targetNodeKey: ""
${target}    trigger: onSlideOpen
    duration: 1
    delay: 0
    enabled: true
`;
  const slideWith = (yaml: string) => `---\n${yaml}---\nSlide text`;
  const names = 'title: &t Trip\nsubtitle: *t\n';

  it.each([
    [
      'references of a slide with an animation',
      names + list(),
      `title: Trip\nsubtitle: Trip\n${list()}`,
    ],
    ['an empty list', 'title: Trip\nanimations: []\n', 'title: Trip\n'],
    ['an empty entry', list().replace(':\n', ':\n  - null\n'), list()],
  ])('leaves out %s', (_name, yaml, written) => {
    const slide = writeOutFrontmatter(slideWith(yaml));
    expect(slide).toBe(slideWith(written));
    expect(writeOutFrontmatter(slide)).toBe(slide);
  });

  it('leaves out references of a slide with other line ends', () => {
    const slide = slideWith(names + list());
    expect(writeOutFrontmatter(slide.replaceAll('\n', '\r\n'))).toBe(
      writeOutFrontmatter(slide),
    );
  });

  it('keeps other line ends when nothing is left out', () => {
    const slide = slideWith(list()).replaceAll('\n', '\r\n');
    expect(writeOutFrontmatter(slide)).toBe(slide);
  });

  it('is gone when it holds nothing but an empty list', () => {
    expect(writeOutFrontmatter(slideWith('animations: []\n'))).toBe(
      'Slide text',
    );
  });

  it('keeps a later note when the animation gets its key', () => {
    const slide = writeOutFrontmatter(slideWith(names + list())).replace(
      'title: Trip',
      'title: Trip # Explain this',
    );
    const [animation] = parseAnimationsFromFrontmatter(slide);
    expect(
      injectAnimationsIntoFrontmatter(slide, [
        { ...animation, targetNodeKey: '7' },
      ]),
    ).toBe(slide.replace('Key: ""', 'Key: "7"'));
  });

  it.each([
    ['references without an animation', names],
    ['references beside an animation without a directive', names + list('')],
    ['own spacing and comments', `# Top\ntitle:   Trip   # why\n\n${list()}`],
  ])('stays as it is with %s', (_name, yaml) => {
    expect(writeOutFrontmatter(slideWith(yaml))).toBe(slideWith(yaml));
  });
});
