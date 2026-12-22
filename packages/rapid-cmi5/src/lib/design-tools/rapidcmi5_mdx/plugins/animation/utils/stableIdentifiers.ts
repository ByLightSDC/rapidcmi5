import { type LexicalEditor } from 'lexical';

import { findDirectiveNodeKeyById } from './directiveResolver';
import { debugLog, AnimationConfig } from '@rapid-cmi5/ui';

/**
 * Resolve animations after loading from storage
 * Updates targetNodeKey to match current editor state
 */
export function resolveAnimations(
  editor: LexicalEditor,
  animations: AnimationConfig[],
): AnimationConfig[] {
  debugLog('🔄 Resolving animation IDs to current node keys...');

  return animations.map((anim) => {
    // PRIORITY 1: Try directive ID first (most reliable for V2 animations)
    if (anim.directiveId) {
      const currentKey = findDirectiveNodeKeyById(editor, anim.directiveId);
      if (currentKey) {
        debugLog(
          `✅ Resolved directive ID ${anim.directiveId} → node key ${currentKey}`,
        );
        return {
          ...anim,
          targetNodeKey: currentKey, // Update to current key
        };
      } else {
        console.warn(
          `Could not resolve directive ID ${anim.directiveId} for animation ${anim.id}`,
        );
      }
    }

    // No resolution possible, keep original key
    console.warn(
      `Animation ${anim.id} has no directiveId, keeping old key ${anim.targetNodeKey}`,
    );
    return anim;
  });
}
