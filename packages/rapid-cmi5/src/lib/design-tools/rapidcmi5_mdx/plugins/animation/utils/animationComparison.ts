import { AnimationConfig } from '@rapid-cmi5/ui';

/**
 * Compare two animation arrays to see if they have meaningful changes
 * Ignores targetNodeKey changes (from key resolution) as those don't represent user edits.
 * Compares directiveId, because an author can retarget an animation by editing it in the source.
 *
 * @param a - First animation array
 * @param b - Second animation array
 * @returns true if animations are equal (ignoring targetNodeKey differences)
 */
export function areAnimationsEqual(
  a: AnimationConfig[],
  b: AnimationConfig[],
): boolean {
  if (a.length !== b.length) return false;

  // Compare each animation (ignoring targetNodeKey which changes on resolution)
  return a.every((animA, index) => {
    const animB = b[index];
    if (!animB) return false;

    // Compare all fields EXCEPT targetNodeKey (which changes legitimately on resolution)
    return (
      animA.id === animB.id &&
      animA.order === animB.order &&
      animA.stableId === animB.stableId &&
      animA.directiveId === animB.directiveId &&
      animA.targetLabel === animB.targetLabel &&
      animA.entranceEffect === animB.entranceEffect &&
      animA.exitEffect === animB.exitEffect &&
      animA.trigger === animB.trigger &&
      animA.duration === animB.duration &&
      animA.delay === animB.delay &&
      animA.easing === animB.easing &&
      animA.direction === animB.direction &&
      animA.enabled === animB.enabled
    );
  });
}

/** The line of a key that the editor finds anew each time a slide is open. */
const targetKeyLine = /^ +targetNodeKey: *(["']?)\d*\1\n/gm;

/**
 * Tells whether two texts of a slide are the same apart from the keys that the
 * editor finds for the targets of the animations. A key with a comment counts
 * as a difference, because the comment is the text of an author.
 *
 * @param a - First text
 * @param b - Second text
 * @returns true if nothing else differs
 */
export function differsOnlyInTargetKeys(a: string, b: string): boolean {
  return a.replace(targetKeyLine, '') === b.replace(targetKeyLine, '');
}
