import { createRootEditorSubscription$, realmPlugin } from '@mdxeditor/editor';
import { COMMAND_PRIORITY_CRITICAL, KEY_TAB_COMMAND } from 'lexical';

/**
 * The list plugin takes Tab for as long as the slide has a selection, and the
 * slide keeps it while the focus is in a form of a block. This command comes
 * first and leaves the key to the browser on anything that is not editable
 * text, such as a field, a button or a select. The text editors of the slide
 * and of its blocks pass their keys on to it.
 */
export const blockTabPlugin = realmPlugin({
  init(realm) {
    realm.pub(createRootEditorSubscription$, (rootEditor) =>
      rootEditor.registerCommand(
        KEY_TAB_COMMAND,
        // A true result ends the command and does not cancel the key.
        ({ target }) =>
          !(target instanceof HTMLElement && target.isContentEditable),
        COMMAND_PRIORITY_CRITICAL,
      ),
    );
  },
});
