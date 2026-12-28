import { addNestedEditorChild$, realmPlugin } from '@mdxeditor/editor';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import {
  $getSelection,
  $isNodeSelection,
  COMMAND_PRIORITY_CRITICAL,
  DELETE_CHARACTER_COMMAND,
  KEY_BACKSPACE_COMMAND,
} from 'lexical';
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
 */
function KeepBlock() {
  const [editor] = useLexicalComposerContext();

  useEffect(
    () =>
      editor.registerCommand(
        KEY_BACKSPACE_COMMAND,
        // The key press can come from an editor inside this one, such as a
        // table cell. This is the same check for an empty field as MDXEditor's.
        (_event, source) => {
          if (source.getRootElement()?.innerText !== '\n') {
            return false;
          }
          // A field with only an image has no text either. The browser cannot
          // delete an image that is selected as a whole, so Lexical does.
          if (
            source
              .getEditorState()
              .read(() => $isNodeSelection($getSelection()))
          ) {
            source.dispatchCommand(DELETE_CHARACTER_COMMAND, true);
          }
          return true;
        },
        COMMAND_PRIORITY_CRITICAL,
      ),
    [editor],
  );

  return null;
}

/**
 * Adds the Backspace handling above to the nested editors of every block, and
 * keeps the content of a block that its nested editor could not read.
 */
export const keepBlockPlugin = realmPlugin({
  init(realm) {
    realm.pub(addNestedEditorChild$, KeepBlock);
    realm.pub(addNestedEditorChild$, KeepUnreadContent);
  },
});
