import { $findMatchingParent, $wrapNodeInElement } from '@lexical/utils';
import {
  $createParagraphNode,
  $getPreviousSelection,
  $getSelection,
  $insertNodes,
  $isNodeSelection,
  $isParagraphNode,
  $isRootOrShadowRoot,
  LexicalNode,
} from 'lexical';

/**
 * Inserts a picture, an audio or a video at the caret, or below the block that
 * is selected as a whole. Lexical would put it in the place of that block.
 */
export function $insertMediaNode(node: LexicalNode) {
  const selection = $getSelection() ?? $getPreviousSelection();
  const selected = $isNodeSelection(selection)
    ? selection.getNodes().at(-1)
    : undefined;
  if (selected) {
    const paragraph = $findMatchingParent(selected, $isParagraphNode);
    if (paragraph) {
      const line = $createParagraphNode();
      paragraph.insertAfter(line);
      line.select();
    } else {
      // The text of a list item has no paragraph around it.
      const index = selected.getIndexWithinParent() + 1;
      selected.getParentOrThrow().select(index, index);
    }
  }

  $insertNodes([node]);
  if ($isRootOrShadowRoot(node.getParentOrThrow())) {
    $wrapNodeInElement(node, $createParagraphNode).selectEnd();
  }
}
