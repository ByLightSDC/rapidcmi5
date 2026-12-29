import { createRootEditorSubscription$, realmPlugin } from '@mdxeditor/editor';
import { mergeRegister } from '@lexical/utils';
import { COMMAND_PRIORITY_CRITICAL, REDO_COMMAND, UNDO_COMMAND } from 'lexical';

/** Calls back at each Undo and Redo on the slide or in one of its blocks. */
export const slideUndoPlugin = realmPlugin<{ onUndo: () => void }>({
  init(realm, params) {
    realm.pub(createRootEditorSubscription$, (rootEditor) =>
      mergeRegister(
        ...[UNDO_COMMAND, REDO_COMMAND].map((command) =>
          rootEditor.registerCommand(
            command,
            () => {
              params?.onUndo();
              return false;
            },
            COMMAND_PRIORITY_CRITICAL,
          ),
        ),
      ),
    );
  },
});
