import type { HistoryState } from '@lexical/react/LexicalHistoryPlugin';
import { mergeRegister } from '@lexical/utils';
import {
  CAN_REDO_COMMAND,
  CAN_UNDO_COMMAND,
  COMMAND_PRIORITY_LOW,
  FOCUS_COMMAND,
  HISTORIC_TAG,
  HISTORY_MERGE_TAG,
  REDO_COMMAND,
  UNDO_COMMAND,
  type LexicalEditor,
} from 'lexical';
import { PASS_ON_TAG, editorsAround } from '../shared/passToSlide';

/** Tells the toolbar whether Undo and Redo have a step in the history. */
export function tellSteps(
  editor: LexicalEditor,
  { undoStack, redoStack }: Pick<HistoryState, 'undoStack' | 'redoStack'>,
) {
  editor.dispatchCommand(CAN_UNDO_COMMAND, undoStack.length > 0);
  editor.dispatchCommand(CAN_REDO_COMMAND, redoStack.length > 0);
}

/**
 * Keeps each step of a history that several editors share within one editor.
 * Lexical keeps one state for each step, so a step from one editor to another
 * would lose what the first one showed before the edit in the other.
 */
export function keepStepsApart(editor: LexicalEditor, history: HistoryState) {
  /** Starts the next step at what the editor of that step shows now. */
  const startAt = (step: HistoryState['current'] | undefined) => {
    if (step && step.editor !== history.current?.editor) {
      history.current = {
        editor: step.editor,
        editorState: step.editor.getEditorState(),
      };
    }
    return false;
  };
  return mergeRegister(
    // The buttons would go on showing what the field with the last cursor could
    // take back, and a press on them would do nothing. The editors around the
    // field get its focus too and have nothing to say about it.
    editor.registerCommand(
      FOCUS_COMMAND,
      (_, source) => {
        if (source === editor) tellSteps(editor, history);
        return false;
      },
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand(
      UNDO_COMMAND,
      () => startAt(history.undoStack.at(-1)),
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerCommand(
      REDO_COMMAND,
      () => startAt(history.redoStack.at(-1)),
      COMMAND_PRIORITY_LOW,
    ),
    editor.registerUpdateListener(
      ({ dirtyElements, dirtyLeaves, editorState, prevEditorState, tags }) => {
        if (
          (dirtyElements.size === 0 && dirtyLeaves.size === 0) ||
          tags.has(HISTORIC_TAG) ||
          tags.has(HISTORY_MERGE_TAG) ||
          history.current?.editorState !== editorState
        )
          return;
        // The step before an edit is what this editor showed, and not what the
        // editor with the last cursor shows.
        const { undoStack } = history;
        const last = undoStack.at(-1);
        if (last && last.editor !== editor) {
          undoStack[undoStack.length - 1] = {
            editor,
            editorState: prevEditorState,
          };
        }
      },
    ),
  );
}

/** The block of a field and the part of it that the field shows. */
const places = new WeakMap<LexicalEditor, string>();

/**
 * Gives a field the steps of the field that was at its place before. Undo can
 * remove a block, and Redo then brings it back with new fields.
 */
export function takeOverSteps(
  field: LexicalEditor,
  place: string,
  { current, redoStack, undoStack }: HistoryState,
) {
  places.set(field, place);
  for (const step of [current, ...undoStack, ...redoStack]) {
    if (step && places.get(step.editor) === place) step.editor = field;
  }
}

const beingLeft = new WeakSet<LexicalEditor>();

/** Says whether what a field passes on now is a step of the slide. */
export const isBeingLeft = (field: LexicalEditor) => beingLeft.has(field);

/** Makes a change that ends the visit of a field, so the slide gets its step. */
export function whileLeaving(field: LexicalEditor, change: () => void) {
  beingLeft.add(field);
  try {
    change();
  } finally {
    beingLeft.delete(field);
  }
}

/** The steps of a field whose result the slide already holds. */
const passedOn = new WeakSet<HistoryState['undoStack'][number]>();

/**
 * Passes what a field shows to the slide while the author stays in the field or
 * goes through its steps. The steps stay in the field, and the slide gets none.
 */
export function passOnWithoutStep(
  field: LexicalEditor,
  { undoStack }: HistoryState,
  write: () => void,
) {
  for (const step of undoStack) if (step.editor === field) passedOn.add(step);
  // The slide can be in an update already, and then writes only after it.
  editorsAround(field)
    .slice(1)
    .reduce(
      (change, outer) => () =>
        outer.update(change, { tag: [HISTORIC_TAG, PASS_ON_TAG] }),
      write,
    )();
}

/**
 * Passes what a field shows to the editor around it. For the slide the visit of
 * the field is one step, or none when the text is what the slide already holds.
 * What the author took back in the field stays for Redo, because new typing has
 * emptied that list already. The steps of the field go at once, and the rest
 * follows when the slide can take it.
 */
export function passOnAsOneStep(
  field: LexicalEditor,
  slide: LexicalEditor,
  histories: { slide: HistoryState; sections: HistoryState },
  isChanged: boolean,
  ownsBlock: boolean,
  write: () => void,
  when: (pass: () => void) => void,
) {
  const { undoStack } = histories.slide;
  for (
    let last = undoStack.at(-1);
    last?.editor === field && !passedOn.has(last);
    last = undoStack.at(-1)
  )
    undoStack.pop();
  when(() => {
    if (histories.slide.current?.editor === field) {
      histories.slide.current = {
        editor: slide,
        editorState: slide.getEditorState(),
      };
    }
    const before = Object.values(histories).map((history) => ({
      history,
      redoStack: history.redoStack,
      steps: history.undoStack.length,
    }));
    write();
    if (isChanged && !ownsBlock) return;
    for (const { history, redoStack, steps } of before) {
      history.redoStack = redoStack;
      if (!isChanged) {
        history.undoStack.length = Math.min(history.undoStack.length, steps);
      }
    }
    tellSteps(field, histories.slide);
  });
}
