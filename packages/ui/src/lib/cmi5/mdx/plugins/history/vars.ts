import { createEmptyHistoryState } from '@lexical/react/LexicalHistoryPlugin.js';
import { Cell } from '@mdxeditor/editor';

export const historyState$ = Cell(createEmptyHistoryState());

/** Makes the history of a field that does not share the one above. */
export const createHistory$ = Cell(createEmptyHistoryState);
