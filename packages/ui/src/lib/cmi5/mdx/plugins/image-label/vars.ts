import { Cell } from '@mdxeditor/editor';
import { signal } from '@preact/signals-react';

/**
 * Maps the id of an image to the key of its open label. It belongs to one editor,
 * because Preview and the editor behind it can show the same image.
 */
export const openLabels$ = Cell<ReadonlyMap<string, string>>(new Map());

/**
 * Indicates whether a label is currently being dragged/dropped.
 *
 * Used to control UI state such as hover targets, drop indicators,
 * and preventing conflicting interactions while dropping.
 */
export const isLabelDropping$ = signal<boolean>(false);

/**
 * Stores the last click position within the image
 *
 * Format: [x, y]
 * - x: horizontal coordinate (pixels)
 * - y: vertical coordinate (pixels)
 *
 * A value of [-1, -1] indicates no valid click has occurred yet.
 */
export const clickPosition$ = signal<number[]>([-1, -1]);
