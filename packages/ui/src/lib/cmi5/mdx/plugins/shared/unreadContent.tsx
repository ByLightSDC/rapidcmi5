import { NESTED_EDITOR_UPDATED_COMMAND } from '@mdxeditor/editor';
import { useCellValue } from '@mdxeditor/gurx';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import { mergeRegister } from '@lexical/utils';
import { Alert } from '@mui/material';
import {
  BLUR_COMMAND,
  COMMAND_PRIORITY_CRITICAL,
  FOCUS_COMMAND,
  LexicalEditor,
  SELECTION_CHANGE_COMMAND,
} from 'lexical';
import { useEffect, useState } from 'react';
import { editorInPlayback$ } from '../../state/vars';

/**
 * Watches a nested editor while it loads its content. The load stops at the
 * first node that no visitor knows. Lexical then leaves the editor empty and
 * only reports the error, so the error is the one sign that the content of the
 * block was not read.
 * @returns A function that ends the watch.
 */
export function watchContentLoad(editor: LexicalEditor, onUnread: () => void) {
  const report = editor._onError;
  editor._onError = (error) => {
    onUnread();
    report(error);
  };
  return () => {
    editor._onError = report;
  };
}

const ignore = () => true;

/**
 * Stops a nested editor that did not read its content from writing to its
 * block, which would replace that content with nothing. The author cannot
 * type in it, and the toolbar does not see it as the editor in use.
 */
export function lockUnreadEditor(editor: LexicalEditor) {
  editor.setEditable(false);
  return mergeRegister(
    // The nested editor follows its parent when that becomes editable again.
    editor.registerEditableListener((editable) => {
      if (editable) editor.setEditable(false);
    }),
    ...[
      BLUR_COMMAND,
      FOCUS_COMMAND,
      NESTED_EDITOR_UPDATED_COMMAND,
      SELECTION_CHANGE_COMMAND,
    ].map((command) =>
      editor.registerCommand(command, ignore, COMMAND_PRIORITY_CRITICAL),
    ),
  );
}

/** Tells the author why the field is empty and where its content can be changed. */
export function UnreadContentMessage() {
  const isPlayback = useCellValue(editorInPlayback$);
  return isPlayback ? null : (
    <Alert severity="warning">
      This content cannot be shown or edited here. It is kept as it is. To
      change it, open the source view with Edit Markdown.
    </Alert>
  );
}

/**
 * Keeps the content that a nested editor could not read. The effects of a
 * child run before those of its parent, so the watch starts before the nested
 * editor loads its content, which it does in the same round of effects.
 */
export function KeepUnreadContent() {
  const [editor] = useLexicalComposerContext();
  const [isUnread, setIsUnread] = useState(false);

  useEffect(() => {
    let unlock: (() => void) | undefined;
    const endWatch = watchContentLoad(editor, () => {
      unlock ??= lockUnreadEditor(editor);
      setIsUnread(true);
    });
    queueMicrotask(endWatch);
    return () => {
      endWatch();
      unlock?.();
    };
  }, [editor]);

  return isUnread ? <UnreadContentMessage /> : null;
}
