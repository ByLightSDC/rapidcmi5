import { addNestedEditorChild$, realmPlugin } from '@mdxeditor/editor';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $getSelection,
  $isNodeSelection,
  COMMAND_PRIORITY_CRITICAL,
  DELETE_CHARACTER_COMMAND,
  KEY_BACKSPACE_COMMAND,
  KEY_DELETE_COMMAND,
  LexicalEditor,
} from 'lexical';
import { mergeRegister } from '@lexical/utils';
import { useEffect } from 'react';
import { KeepUnreadContent } from './unreadContent';

/**
 * Keeps a block when the author presses Backspace in one of its empty fields.
 *
 * The nested editor of MDXEditor removes its whole block in that case. It also
 * lets the browser handle the same key press, which then deletes whatever is
 * next to the removed block. Lexical calls handlers of the same priority in the
 * order they were registered, and the effects of a child run before those of
 * its parent, so this handler runs first and stops the one of MDXEditor.
 *
 * The browser still handles the key press. The focus stays in the field, so it
 * can turn an empty list item into a paragraph but cannot reach the block.
 *
 * Delete removes a selected image in the same way. The field of a section stops
 * that key when it has no text, so the image would stay.
 */
function KeepBlock() {
  const [editor] = useLexicalComposerContext();

  useEffect(() => {
    // The key press can come from an editor inside this one, such as a table
    // cell. This is the same check for an empty field as MDXEditor's.
    const isEmpty = (source: LexicalEditor) =>
      source.getRootElement()?.innerText === '\n';
    // A field with only an image has no text either. The browser cannot delete
    // an image that is selected as a whole, so Lexical does.
    const deleteSelectedNode = (source: LexicalEditor, isBackward: boolean) =>
      source.getEditorState().read(() => $isNodeSelection($getSelection())) &&
      source.dispatchCommand(DELETE_CHARACTER_COMMAND, isBackward);

    return mergeRegister(
      editor.registerCommand(
        KEY_BACKSPACE_COMMAND,
        (_event, source) => {
          if (!isEmpty(source)) return false;
          deleteSelectedNode(source, true);
          return true;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
      editor.registerCommand(
        KEY_DELETE_COMMAND,
        (_event, source) =>
          isEmpty(source) && deleteSelectedNode(source, false),
        COMMAND_PRIORITY_CRITICAL,
      ),
    );
  }, [editor]);

  return null;
}

/**
 * Adds the handling of Backspace and Delete above to the nested editors of every block, and
 * keeps the content of a block that its nested editor could not read.
 */
export const keepBlockPlugin = realmPlugin({
  init(realm) {
    realm.pub(addNestedEditorChild$, KeepBlock);
    realm.pub(addNestedEditorChild$, KeepUnreadContent);
  },
});
