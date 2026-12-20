import { AnimationConfig, AnimationTrigger } from '@rapid-cmi5/ui';
import { areAnimationsEqual } from './animationComparison';

const animation: AnimationConfig = {
  id: 'animation-1',
  order: 1,
  targetNodeKey: '12',
  directiveId: 'anim_fadeIn_1',
  trigger: AnimationTrigger.ON_SLIDE_OPEN,
  duration: 0.5,
  delay: 0,
  enabled: true,
};

describe('areAnimationsEqual', () => {
  it('treats lists that differ only in directiveId as different', () => {
    expect(
      areAnimationsEqual(
        [animation],
        [{ ...animation, directiveId: 'anim_fadeIn_2' }],
      ),
    ).toBe(false);
  });

  it('ignores a difference in targetNodeKey', () => {
    expect(
      areAnimationsEqual([animation], [{ ...animation, targetNodeKey: '99' }]),
    ).toBe(true);
  });
});
