import {
  $getNodeByKey,
  $getRoot,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';

import { $getEditorNodes, findDirectiveNodeKeyById } from './directiveResolver';
import { debugLog, AnimationConfig } from '@rapid-cmi5/ui';

/**
 * Simple string hash function for generating content-based IDs
 */
function simpleHash(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return Math.abs(hash).toString(16);
}

function isMediaType(type: string) {
  return type === 'image' || type === 'video' || type === 'audio';
}

function getMediaId(node: LexicalNode, type: string): string | undefined {
  if (type === 'video') {
    if ('getVideoId' in node && typeof node.getVideoId === 'function') {
      const id: unknown = node.getVideoId();
      if (typeof id === 'string') return id.slice(0, 8);
    }
  } else if ('getId' in node && typeof node.getId === 'function') {
    const id: unknown = node.getId();
    if (typeof id === 'string') return id.slice(0, 8);
  }
  return undefined;
}

/**
 * Generate a stable identifier for a Lexical node
 * Format: "nodeType:index:textHash"
 * Example: "heading:0:a3f2" or "paragraph:2:b7e1"
 */
export function generateStableId(
  editor: LexicalEditor,
  nodeKey: string,
): string | null {
  let stableId: string | null = null;

  editor.getEditorState().read(() => {
    try {
      const node = $getNodeByKey(nodeKey);
      if (!node) {
        console.warn('Cannot generate stable ID: node not found:', nodeKey);
        return;
      }

      const nodeType = node.getType();

      const type = nodeType.toLowerCase();
      if (isMediaType(type)) {
        const id = getMediaId(node, type);
        if (id) stableId = [type, 0, id].join(':');
        return;
      }

      // FOR OTHER NODES: Use the hierarchical approach (search root children)
      const root = $getRoot();
      const allChildren = root.getChildren();

      // Find the index of this node among its siblings of the same type
      let index = 0;
      let found = false;

      for (const child of allChildren) {
        if (child.getType() === nodeType) {
          if (child.getKey() === nodeKey) {
            found = true;
            break;
          }
          index++;
        }
      }

      if (!found) {
        console.warn(
          `Node not found in root children: ${nodeKey} (${nodeType})`,
        );
        return;
      }

      const contentHash = simpleHash(node.getTextContent()).substring(0, 4);

      stableId = `${nodeType}:${index}:${contentHash}`;
      debugLog(
        `📌 Generated stable ID: ${stableId} for node ${nodeKey} (${nodeType})`,
      );
    } catch (error) {
      console.error('Error generating stable ID:', error);
    }
  });

  return stableId;
}

/**
 * Find a node by its stable ID
 * Returns the current runtime nodeKey for that element
 */
export function findNodeKeyByStableId(
  editor: LexicalEditor,
  stableId: string,
): string | null {
  let foundKey: string | null = null;

  editor.getEditorState().read(() => {
    try {
      const parts = stableId.split(':');
      if (parts.length !== 3) {
        console.warn('Invalid stable ID format:', stableId);
        return;
      }

      const [targetType, indexStr, expectedHash] = parts;
      const targetIndex = parseInt(indexStr, 10);

      const type = targetType.toLowerCase();
      if (isMediaType(type)) {
        for (const node of $getEditorNodes()) {
          if (
            node.getType() === type &&
            getMediaId(node, type) === expectedHash
          ) {
            foundKey = node.getKey();
            return;
          }
        }
        console.warn('Could not resolve media stable ID:', stableId);
        return;
      }

      // FOR OTHER NODES: Use the hierarchical approach (search root children)
      const root = $getRoot();
      const allChildren = root.getChildren();

      let currentIndex = 0;
      for (const child of allChildren) {
        if (child.getType() === targetType) {
          if (currentIndex === targetIndex) {
            // Found the right position, verify hash
            const actualHash = simpleHash(child.getTextContent()).substring(
              0,
              4,
            );

            if (actualHash === expectedHash) {
              foundKey = child.getKey();
              debugLog(
                `✅ Resolved stable ID ${stableId} → node key ${foundKey}`,
              );
            } else {
              console.warn(
                `⚠️ Hash mismatch for ${stableId}: expected ${expectedHash}, got ${actualHash}`,
              );
              // Still return the key, as position + type match
              foundKey = child.getKey();
            }
            break;
          }
          currentIndex++;
        }
      }

      if (!foundKey) {
        console.warn(`❌ Could not resolve stable ID: ${stableId}`);
      }
    } catch (error) {
      console.error('Error finding node by stable ID:', error);
    }
  });

  return foundKey;
}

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
