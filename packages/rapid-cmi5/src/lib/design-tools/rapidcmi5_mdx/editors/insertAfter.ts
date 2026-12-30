import {
  $createParagraphNode,
  $getNodeByKey,
  $getRoot,
  $isParagraphNode,
  createCommand,
  type LexicalEditor,
} from 'lexical';

export interface BlockPosition {
  button: HTMLElement;
  /** Gives the focus back when the author leaves the list, else the button gets it. */
  returnFocus?: () => void;
  after: string | null;
}

export const OPEN_INSERT_AFTER = createCommand<BlockPosition>();

/** Wait for a choice before making room so that dismissing Insert leaves no edit. */
export function startWriting(editor: LexicalEditor, after: string | null) {
  if (!editor.isEditable()) return false;
  let ready = false;
  editor.update(
    () => {
      const root = $getRoot();
      const previous =
        after === null ? root.getLastChild() : $getNodeByKey(after);
      if (after !== null && previous?.getParent() !== root) return;
      if ($isParagraphNode(previous) && previous.isEmpty()) {
        previous.selectEnd();
      } else {
        const line = $createParagraphNode();
        if (previous) previous.insertAfter(line);
        else root.append(line);
        line.selectStart();
      }
      ready = true;
    },
    { discrete: true },
  );
  return ready;
}
