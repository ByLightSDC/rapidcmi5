import { Cell } from '@mdxeditor/editor';

/**
 * Maps the id of an image to the key of its open label. It belongs to one editor,
 * because Preview and the editor behind it can show the same image.
 */
export const openLabels$ = Cell<ReadonlyMap<string, string>>(new Map());
