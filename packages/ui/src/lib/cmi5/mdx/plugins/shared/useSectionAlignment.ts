import type { HistoryState } from '@lexical/react/LexicalHistoryPlugin';
import {
  activeEditor$,
  useRealm,
  useMdastNodeUpdater,
} from '@mdxeditor/editor';
import type { Realm } from '@mdxeditor/gurx';
import type { LexicalEditor } from 'lexical';
import type { ContainerDirective } from 'mdast-util-directive';
import { historyState$, slideHistory$ } from '../history/vars';
import type { TextAlign } from './useScopedAlignmentStyles';

type Step = HistoryState['undoStack'][number];

// An alignment goes on the slide between two edits in the section.
const alignments = new WeakMap<
  Step,
  { editor: LexicalEditor; before?: Step }
>();

export function isAlignment(
  realm: Realm,
  editor: LexicalEditor,
  direction: 'undo' | 'redo',
) {
  const history = realm.getValue(slideHistory$);
  if (direction === 'redo' && !history.redoStack.length) return false;
  // Undo makes the state just before the alignment current.
  const step =
    direction === 'undo' ? history.undoStack.at(-1) : history.current;
  const alignment = step && alignments.get(step);
  return (
    alignment?.editor === editor &&
    alignment.before === realm.getValue(historyState$).undoStack.at(-1)
  );
}

export function useSectionAlignment(mdastNode: ContainerDirective) {
  const update = useMdastNodeUpdater();
  const realm = useRealm();
  return (value: TextAlign) => {
    const editor = realm.getValue(activeEditor$);
    const history = realm.getValue(slideHistory$);
    const last = history.undoStack.at(-1);
    update({
      ...mdastNode,
      attributes: {
        ...mdastNode.attributes,
        textAlign: value === 'left' ? undefined : value,
      },
    });
    const step = history.undoStack.at(-1);
    if (editor && step && step !== last) {
      alignments.set(step, {
        editor,
        before: realm.getValue(historyState$).undoStack.at(-1),
      });
      editor.focus();
    }
  };
}
