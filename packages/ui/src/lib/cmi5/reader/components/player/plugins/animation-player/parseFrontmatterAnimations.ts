import { AnimationConfig } from '../../../../../mdx/animation/types/Animation.types';
import { debugLog } from '../../../../../../utility/logger';
import { parseAnimation } from '../../../../../mdx/animation/parseAnimation';
import * as yaml from 'js-yaml';

/**
 * Reads the animations that can be played. Any other entry of the list is left
 * out, so it cannot hide a block or change the order of the rest. A course that
 * nobody edits keeps its effects and its entries with a quoted order, without
 * an id or without a delay, which the editor does not read.
 */
export function readAnimations(
  entries: (Partial<AnimationConfig> | null)[],
): AnimationConfig[] {
  return entries.flatMap((entry) => {
    const order = Number(entry?.order);
    // Without a delay the next animation does not wait, which NaN keeps so.
    const animation = parseAnimation({ id: '', delay: NaN, ...entry, order });
    if (!entry || !animation || Number.isNaN(order)) return [];
    const { entranceEffect, exitEffect, direction } = entry;
    // Playback finds a block by this key, and only the directive is unique.
    const targetNodeKey = animation.directiveId || animation.targetNodeKey;
    return [
      { ...animation, entranceEffect, exitEffect, direction, targetNodeKey },
    ];
  });
}

/**
 * Parse animations directly from markdown string
 * This is called every time slide content changes
 */
export function parseFrontmatterAnimations(
  markdown: string,
): AnimationConfig[] {
  if (!markdown || typeof markdown !== 'string') {
    debugLog(
      '⚠️ No markdown content to parse',
      undefined,
      undefined,
      'animation',
    );
    return [];
  }

  debugLog(
    '🔍 Parsing frontmatter from markdown...',
    undefined,
    undefined,
    'animation',
  );

  // Extract frontmatter between --- markers
  const frontmatterMatch = markdown.match(/^---\n([\s\S]*?)\n---/);

  if (!frontmatterMatch) {
    debugLog(
      '📄 No frontmatter found in markdown',
      undefined,
      undefined,
      'animation',
    );
    return [];
  }

  const frontmatterYaml = frontmatterMatch[1];
  debugLog(
    '📋 Found frontmatter YAML:',
    frontmatterYaml.substring(0, 100) + '...',
    undefined,
    'animation',
  );

  try {
    const frontmatter: any = yaml.load(frontmatterYaml);
    debugLog('✅ Parsed frontmatter:', frontmatter, undefined, 'animation');

    if (
      frontmatter &&
      frontmatter.animations &&
      Array.isArray(frontmatter.animations)
    ) {
      const animations = readAnimations(frontmatter.animations);
      debugLog(
        `🎬 Found ${animations.length} animations!`,
        undefined,
        undefined,
        'animation',
      );

      // Store in window for backward compatibility with getSlideAnimations()
      (window as any).__slideAnimations = animations;

      return animations;
    } else {
      debugLog(
        '📭 No animations array in frontmatter',
        undefined,
        undefined,
        'animation',
      );
      return [];
    }
  } catch (error) {
    console.error('❌ Error parsing frontmatter YAML:', error);
    return [];
  }
}
