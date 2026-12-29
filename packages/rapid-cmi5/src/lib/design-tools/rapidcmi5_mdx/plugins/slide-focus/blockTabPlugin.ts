import { createRootEditorSubscription$, realmPlugin } from '@mdxeditor/editor';
import {
  COMMAND_PRIORITY_CRITICAL,
  KEY_ENTER_COMMAND,
  KEY_TAB_COMMAND,
} from 'lexical';

/**
 * The slide keeps its cursor while the focus is in a block, so the list plugin
 * takes Tab and the editor takes Enter for the text at that cursor. These
 * commands come first and leave the key to the browser on anything that is not
 * editable text, such as a field, a button or a select. The text editors of the
 * slide and of its blocks pass their keys on to it.
 */
export const blockTabPlugin = realmPlugin({
  init(realm) {
    // A true result ends the command and does not cancel the key.
    const isOutsideText = (event: KeyboardEvent | null) =>
      event !== null &&
      !(event.target instanceof HTMLElement && event.target.isContentEditable);
    realm.pub(createRootEditorSubscription$, [
      (editor) =>
        editor.registerCommand(
          KEY_TAB_COMMAND,
          isOutsideText,
          COMMAND_PRIORITY_CRITICAL,
        ),
      (editor) =>
        editor.registerCommand(
          KEY_ENTER_COMMAND,
          isOutsideText,
          COMMAND_PRIORITY_CRITICAL,
        ),
    ]);
  },
});
