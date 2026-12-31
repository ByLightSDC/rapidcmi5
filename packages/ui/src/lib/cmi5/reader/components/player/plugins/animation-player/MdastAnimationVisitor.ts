import { MdastImportVisitor } from '@mdxeditor/editor';
import { Yaml } from 'mdast';
import * as yaml from 'js-yaml';
import { debugLog } from '../../../../../../utility/logger';
import { readAnimations } from './parseFrontmatterAnimations';

/**
 * Parse animations from markdown frontmatter
 * Used by CMI5 player to read animation configurations
 */
export const MdastAnimationVisitor: MdastImportVisitor<Yaml> = {
  testNode: (node) => {
    const isYaml = node.type === 'yaml';
    debugLog(
      '🔍 Animation visitor testNode:',
      { type: node.type, isYaml },
      undefined,
      'animation',
    );
    return isYaml;
  },

  visitNode({ mdastNode }) {
    debugLog(
      '🎯 Animation visitor visitNode called',
      undefined,
      undefined,
      'animation',
    );
    debugLog('📄 YAML value:', mdastNode.value, undefined, 'animation');

    try {
      // Parse frontmatter
      const frontmatter: any = yaml.load(mdastNode.value || '');
      debugLog('✅ Parsed frontmatter:', frontmatter, undefined, 'animation');

      // Extract animations
      if (
        frontmatter &&
        frontmatter.animations &&
        Array.isArray(frontmatter.animations)
      ) {
        const animations = readAnimations(frontmatter.animations);
        debugLog(
          `📋 Found ${animations.length} animations in frontmatter`,
          undefined,
          undefined,
          'animation',
        );

        // Store animations in a global variable or context for the player to access
        // This is a simple approach - in production you might use a more sophisticated state management
        (window as any).__slideAnimations = animations;

        return animations;
      } else {
        console.warn('⚠️ No animations found in frontmatter:', {
          hasFrontmatter: !!frontmatter,
          hasAnimations: frontmatter?.animations,
          isArray: Array.isArray(frontmatter?.animations),
        });
      }
    } catch (error) {
      console.error('❌ Error parsing animation frontmatter:', error);
    }

    return null;
  },
};
