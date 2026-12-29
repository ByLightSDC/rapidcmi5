import { AnimationConfig, AnimationTrigger } from '@rapid-cmi5/ui';
import {
  areAnimationsEqual,
  differsOnlyInTargetKeys,
} from './animationComparison';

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

describe('differsOnlyInTargetKeys', () => {
  const slide = (key: string, title = 'title: Trip') =>
    `---\n${title}\nanimations:\n  - id: anim_1\n${key}    order: 1\n---\n\nIntro`;
  const shown = slide('    targetNodeKey: ""\n');

  it.each([
    ['a new key', '    targetNodeKey: "12"\n'],
    ['a new key in single quotes', "    targetNodeKey: '12'\n"],
    ['no key', ''],
  ])('accepts %s', (_what, key) => {
    expect(differsOnlyInTargetKeys(slide(key), shown)).toBe(true);
  });

  it.each([
    ['a comment on the key', slide('    targetNodeKey: "12" # note\n')],
    ['another title', slide('', 'title: &t Trip')],
    ['a comment on the title', slide('', 'title: Trip # note')],
    ['another body', `${shown} one`],
    ['a header that is gone', 'Intro'],
  ])('reports %s', (_what, text) => {
    expect(differsOnlyInTargetKeys(text, shown)).toBe(false);
  });

  const line = (key: number) => `    targetNodeKey: ${key}\n`;
  it.each([
    ['in the body', (key: number) => `${shown}\n\n${line(key)}`],
    ['in the body without a header', (key: number) => `Intro\n\n${line(key)}`],
    [
      'in an animation list of the body',
      (key: number) =>
        `---\ntitle: Trip\n---\n\nanimations:\n  - id: a\n${line(key)}`,
    ],
    [
      'in another field of the header',
      (key: number) => slide('', `notes:\n  - id: a\n${line(key)}title: Trip`),
    ],
    [
      'in a text of an animation',
      (key: number) => slide(`    targetLabel: |\n  ${line(key)}`),
    ],
  ])('reports a line like a key %s', (_where, textWith) => {
    expect(differsOnlyInTargetKeys(textWith(5), textWith(6))).toBe(false);
  });

  it('accepts new keys of every animation in a list without an indent', () => {
    const list = (first: string, second: string) =>
      `---\nanimations:\n- id: a\n  targetNodeKey: ${first}\n- id: b\n  targetNodeKey: ${second}\n  order: 2\ntitle: Trip\n---\nIntro`;
    expect(differsOnlyInTargetKeys(list('"5"', '""'), list('"7"', '"8"'))).toBe(
      true,
    );
  });
});
