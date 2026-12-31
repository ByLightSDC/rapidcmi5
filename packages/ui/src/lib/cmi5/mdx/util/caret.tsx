import { $isDirectiveNode } from '@mdxeditor/editor';
import { $getNodeByKey, type LexicalEditor } from 'lexical';

/**
 * Puts the cursor in a new directive. Its field appears within a few frames. Once
 * the field has the cursor, the author can go elsewhere, so it is not moved again.
 */
export function placeCaretInsideDirective(
  editor: LexicalEditor,
  insertedKey: string,
  attempts = 0,
) {
  if (attempts > 6) return;

  requestAnimationFrame(() => {
    const block = editor.getElementByKey(insertedKey);
    if (block?.contains(document.activeElement)) return;
    editor.update(() => {
      const node = $getNodeByKey(insertedKey);
      if ($isDirectiveNode(node)) node.select();
    });
    placeCaretInsideDirective(editor, insertedKey, attempts + 1);
  });
}
