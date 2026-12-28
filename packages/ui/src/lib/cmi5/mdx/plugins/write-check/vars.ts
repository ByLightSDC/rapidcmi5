import { Cell } from '@mdxeditor/editor';

/** The title of the open slide, for the messages about it. */
export const slideTitle$ = Cell('');

/** Why the last edits of the open slide cannot be written as Markdown. */
export const editError$ = Cell<string | null>(null);

/** Counts the opened slides, so that no source editor is kept for the next. */
export const openedSlides$ = Cell(0);
