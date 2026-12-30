import { useEffect } from 'react';
import { useLexicalComposerContext } from '@lexical/react/LexicalComposerContext';
import type { Realm } from '@mdxeditor/gurx';
import { tableCellSelection$ } from '@rapid-cmi5/ui';
import {
  activeEditor$,
  addComposerChild$,
  addNestedEditorChild$,
  createRootEditorSubscription$,
  currentSelection$,
  inFocus$,
  realmPlugin,
  useRealm,
} from '@mdxeditor/editor';
import {
  $createRangeSelectionFromDom,
  $getSelection,
  $isParagraphNode,
  $isRangeSelection,
  $isTextNode,
  $setSelection,
  COMMAND_PRIORITY_CRITICAL,
  KEY_DOWN_COMMAND,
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

// A click or End can move the browser caret before selectionchange reaches
// Lexical. Read that position before Enter splits a line or Ctrl+K opens a link.
function followPageSelection(editor: LexicalEditor, realm: Realm) {
  return editor.registerCommand(
    KEY_DOWN_COMMAND,
    (event, source) => {
      if (
        source !== editor ||
        event.target !== editor.getRootElement() ||
        event.isComposing ||
        !editor.isEditable() ||
        !(
          event.key === 'Enter' ||
          (event.key === 'k' && (event.ctrlKey || event.metaKey))
        )
      )
        return false;
      const current = $getSelection();
      const page = editor.getRootElement()?.ownerDocument.getSelection();
      if (!$isRangeSelection(current) || !page?.rangeCount) return false;
      const live = $createRangeSelectionFromDom(page, editor);
      if (!live) return false;
      const moved =
        !current.anchor.is(live.anchor) || !current.focus.is(live.focus);
      if (moved) {
        const node = live.anchor.getNode();
        if ($isTextNode(node)) {
          live.setFormat(node.getFormat());
          live.setStyle(node.getStyle());
        } else if ($isParagraphNode(node) && node.isEmpty()) {
          live.setFormat(node.getTextFormat());
          live.setStyle(node.getTextStyle());
        }
        $setSelection(live);
      }
      // The caret can already be correct in a nested field while the link
      // shortcut is still bound to the editor the author just left.
      if (event.key === 'k' && realm.getValue(activeEditor$) !== editor) {
        realm.pub(activeEditor$, editor);
        realm.pub(currentSelection$, moved ? live : current);
      }
      return false;
    },
    COMMAND_PRIORITY_CRITICAL,
  );
}

// Waiting for the active editor would miss the first key after a click
// into a nested editor when selectionchange is still pending.
function PageSelection() {
  const [editor] = useLexicalComposerContext();
  const realm = useRealm();
  useEffect(() => followPageSelection(editor, realm), [editor, realm]);
  return null;
}

/**
 * The text editor takes each change of the selection for a focus. The browser
 * reports the change late, and a dialog can have taken the focus back by then.
 * The slide would take the focus with the next text that it is given, and what
 * the author types after that would go to the start of the slide.
 */
export const slideFocusPlugin = realmPlugin({
  init(realm) {
    realm.pub(addComposerChild$, PageSelection);
    realm.pub(addNestedEditorChild$, PageSelection);
    realm.pub(tableCellSelection$, PageSelection);
    // The editor registers its own command first, so this one has the last word.
    realm.pub(createRootEditorSubscription$, (rootEditor) =>
      onSelectionWithoutFocus(rootEditor, () => realm.pub(inFocus$, false)),
    );
  },
});
