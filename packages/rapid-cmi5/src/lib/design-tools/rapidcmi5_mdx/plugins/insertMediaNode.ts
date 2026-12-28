import { $findMatchingParent, $wrapNodeInElement } from '@lexical/utils';
import { holdsOneParagraph } from '@rapid-cmi5/ui';
import {
  $createParagraphNode,
  $getEditor,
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
 * is selected as a whole. Lexical would put it in the place of that block. A list
 * item and a field that saves one paragraph take it right after that block.
 */
export function $insertMediaNode(node: LexicalNode) {
  const selection = $getSelection() ?? $getPreviousSelection();
  const selected = $isNodeSelection(selection)
    ? selection.getNodes().at(-1)
    : undefined;
  if (selected) {
    const paragraph = holdsOneParagraph($getEditor())
      ? null
      : $findMatchingParent(selected, $isParagraphNode);
    if (paragraph) {
      const line = $createParagraphNode();
      paragraph.insertAfter(line);
      line.select();
    } else {
      const index = selected.getIndexWithinParent() + 1;
      selected.getParentOrThrow().select(index, index);
    }
  }

  $insertNodes([node]);
  if ($isRootOrShadowRoot(node.getParentOrThrow())) {
    $wrapNodeInElement(node, $createParagraphNode).selectEnd();
  }
}
