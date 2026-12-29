import { $isLinkNode } from '@lexical/link';
import {
  $copyNode,
  $createRangeSelection,
  $getEditor,
  $getNearestNodeFromDOMNode,
  $isDecoratorNode,
  $setSelection,
  isSelectionWithinEditor,
  LexicalNode,
} from 'lexical';
import { $insertMediaNode } from './insertMediaNode';

/**
 * Moves a picture or a video to the place where it is dropped. The node itself
 * moves, so it keeps everything it has. Its link goes along, and words that share
 * the link keep theirs. A place that is not in the text of this editor, such as a
 * field in a grid or a tab or the frame of a block, leaves the media where it was.
 */
export function $moveMediaNode(node: LexicalNode, place: Range | null) {
  const container = place?.startContainer;
  if (
    !container ||
    !isSelectionWithinEditor($getEditor(), container, container) ||
    $isDecoratorNode($getNearestNodeFromDOMNode(container))
  ) {
    return;
  }

  const selection = $createRangeSelection();
  selection.applyDOMRange(place);
  const link = node.getParent();
  const isLinked = $isLinkNode(link);
  const moved = isLinked && link.getChildrenSize() === 1 ? link : node;

  $setSelection(selection);
  moved.remove();
  // When only the link moves, the history sees no change and adds no Undo step.
  node.markDirty();
  $insertMediaNode(
    isLinked && moved === node ? $copyNode(link).append(node) : moved,
  );
}
