import { AnimationConfig, debugLog, parseAnimation } from '@rapid-cmi5/ui';
import { parse as parseYaml } from 'yaml';

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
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
