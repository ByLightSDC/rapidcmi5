import {
  $addUpdateTag,
  $onUpdate,
  getNearestEditorFromDOMNode,
  SKIP_DOM_SELECTION_TAG,
  type LexicalEditor,
  type LexicalNode,
} from 'lexical';
import { isSection } from '../plugins/shared/useNestedFieldCapture';
import type { BlockPosition } from './insertParagraphAfter';

/** Removes the block, and leaves the cursor where Undo brings the block back. */
export function removeBlock({ parentEditor, lexicalNode }: BlockPosition) {
  parentEditor.update(() => {
    if (!lexicalNode.isAttached()) return;
    const previous = lexicalNode.getPreviousSibling();
    if (previous) lexicalNode.selectPrevious();
    else lexicalNode.selectNext();
    lexicalNode.remove();
    const field = previous && lastTextField(parentEditor, previous);
    if (field) {
      $addUpdateTag(SKIP_DOM_SELECTION_TAG);
      $onUpdate(() => field.focus(undefined, { defaultSelection: 'rootEnd' }));
      return;
    }
    // Between two blocks the browser can give the focus to one of their fields,
    // which then has the keys, but not the cursor.
    $onUpdate(() =>
      parentEditor.getRootElement()?.focus({ preventScroll: true }),
    );
  });
}

/**
 * The last open field of a block. A section or a table cell has an Undo history
 * of its own, which does not know of the removal, so it does not count.
 */
function lastTextField(parentEditor: LexicalEditor, node: LexicalNode) {
  const fields = parentEditor
    .getElementByKey(node.getKey())
    ?.querySelectorAll<HTMLElement>('[contenteditable="true"]');
  const field = Array.from(fields ?? [])
    .reverse()
    .find(
      (element) =>
        !element.querySelector('[contenteditable="true"]') &&
        element.getClientRects().length > 0,
    );
  const editor = field && getNearestEditorFromDOMNode(field);
  if (!editor || editor.getRootElement() !== field) return undefined;
  return isSection(editor) || field.closest('td, th') ? undefined : editor;
}
