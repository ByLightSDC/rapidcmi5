import { AnimationTrigger, EntranceEffect } from '@rapid-cmi5/ui';
import { injectAnimationsIntoFrontmatter } from './LexicalAnimationExport';
import { parseAnimationsFromFrontmatter } from './MdastAnimationImport';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('../types/Animation.types'),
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
