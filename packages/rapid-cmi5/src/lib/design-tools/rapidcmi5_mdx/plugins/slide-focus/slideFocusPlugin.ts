import {
  createRootEditorSubscription$,
  inFocus$,
  realmPlugin,
} from '@mdxeditor/editor';
import {
  COMMAND_PRIORITY_CRITICAL,
  LexicalEditor,
  SELECTION_CHANGE_COMMAND,
} from 'lexical';

/**
 * Calls back when the selection of the slide changes while the focus is
 * somewhere else.
 */
export const onSelectionWithoutFocus = (
  rootEditor: LexicalEditor,
  callback: () => void,
) =>
  rootEditor.registerCommand(
    SELECTION_CHANGE_COMMAND,
    () => {
      if (!rootEditor.getRootElement()?.contains(document.activeElement)) {
        callback();
      }
      return false;
    },
    COMMAND_PRIORITY_CRITICAL,
  );

/**
 * The text editor takes each change of the selection for a focus. The browser
 * reports the change late, and a dialog can have taken the focus back by then.
 * The slide would take the focus with the next text that it is given, and what
 * the author types after that would go to the start of the slide.
 */
export const slideFocusPlugin = realmPlugin({
  init(realm) {
    // The editor registers its own command first, so this one has the last word.
    realm.pub(createRootEditorSubscription$, (rootEditor) =>
      onSelectionWithoutFocus(rootEditor, () => realm.pub(inFocus$, false)),
    );
  },
});
