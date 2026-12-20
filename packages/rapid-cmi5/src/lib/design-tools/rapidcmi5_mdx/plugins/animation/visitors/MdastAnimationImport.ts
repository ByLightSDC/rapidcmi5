import {
  AnimationConfig,
  AnimationTrigger,
  EntranceEffect,
  ExitEffect,
  debugLog,
} from '@rapid-cmi5/ui';
import { parse as parseYaml } from 'yaml';

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function parseAnimation(value: unknown): AnimationConfig | undefined {
  if (!isRecord(value)) return;
  const { id, order, duration, delay, enabled } = value;
  const trigger = Object.values(AnimationTrigger).find(
    (t) => t === value.trigger,
  );
  if (
    typeof id !== 'string' ||
    typeof order !== 'number' ||
    typeof duration !== 'number' ||
    typeof delay !== 'number' ||
    typeof enabled !== 'boolean' ||
    !trigger
  )
    return;

  // Older slides use a node key. Newer slides use a directive ID.
  const targetNodeKey =
    typeof value.targetNodeKey === 'string' ? value.targetNodeKey : '';
  const directiveId =
    typeof value.directiveId === 'string' ? value.directiveId : '';
  if (!targetNodeKey && !directiveId) return;

  const directions: AnimationConfig['direction'][] = [
    'top',
    'bottom',
    'left',
    'right',
  ];
  return {
    id,
    order,
    targetNodeKey,
    directiveId,
    trigger,
    duration,
    delay,
    enabled,
    stableId: typeof value.stableId === 'string' ? value.stableId : undefined,
    targetLabel:
      typeof value.targetLabel === 'string' ? value.targetLabel : undefined,
    entranceEffect: Object.values(EntranceEffect).find(
      (e) => e === value.entranceEffect,
    ),
    exitEffect: Object.values(ExitEffect).find((e) => e === value.exitEffect),
    easing: typeof value.easing === 'string' ? value.easing : undefined,
    direction: directions.find((d) => d === value.direction),
  };
}

/**
 * Parse animations from markdown frontmatter
 * @param markdown - The markdown content with frontmatter
 * @returns Array of animation configs, or empty array if none found
 */
export function parseAnimationsFromFrontmatter(
  markdown: string,
): AnimationConfig[] {
  try {
    // Extract frontmatter from markdown (between --- markers)
    const frontmatterMatch = markdown.match(/^---\s*\n([\s\S]*?)\n---/);
    if (!frontmatterMatch) {
      return [];
    }

    const frontmatter = frontmatterMatch[1];
    const parsed: unknown = parseYaml(frontmatter);

    if (!isRecord(parsed) || !Array.isArray(parsed.animations)) return [];

    const validAnimations = parsed.animations
      .map(parseAnimation)
      .filter(
        (animation): animation is AnimationConfig => animation !== undefined,
      );
    debugLog('Loaded animations from frontmatter:', validAnimations);
    return validAnimations;
  } catch (error) {
    console.error('Error parsing animations from frontmatter:', error);
    return [];
  }
}
