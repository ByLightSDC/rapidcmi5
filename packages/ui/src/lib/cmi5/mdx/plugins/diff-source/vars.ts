import type { EditorView } from '@codemirror/view';
import { Cell } from '@mdxeditor/gurx';

/** The editor of the source view while it is open. */
export const sourceView$ = Cell<EditorView | null>(null);
