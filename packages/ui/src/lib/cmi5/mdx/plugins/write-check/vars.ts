import { Cell } from '@mdxeditor/editor';

/** The title of the open slide, for the messages about it. */
export const slideTitle$ = Cell('');

/** Why the last edits of the open slide cannot be written as Markdown. */
export const editError$ = Cell<string | null>(null);
