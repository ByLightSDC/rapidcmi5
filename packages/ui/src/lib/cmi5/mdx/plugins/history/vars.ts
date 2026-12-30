import {
  createEmptyHistoryState,
  type HistoryState,
} from '@lexical/react/LexicalHistoryPlugin.js';
import {
  Cell,
  historyState$ as editorHistory$,
  type NodeRef,
} from '@mdxeditor/editor';

/**
 * The Undo history of the slide. The editor exports it without a type, so other
 * packages take it from here.
 */
export const slideHistory$: NodeRef<HistoryState> = editorHistory$;

export const historyState$ = Cell(createEmptyHistoryState());

/** Makes the history of a field that does not share the one above. */
export const createHistory$ = Cell(createEmptyHistoryState);
