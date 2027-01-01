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

export function undoIsAlignment(realm: Realm, editor: LexicalEditor) {
  const step = realm.getValue(slideHistory$).undoStack.at(-1);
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
