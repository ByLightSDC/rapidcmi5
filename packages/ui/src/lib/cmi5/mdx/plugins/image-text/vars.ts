import { signal } from '@preact/signals-react';

/**
 * Indicates whether a label is currently being dragged/dropped.
 *
 * Used to control UI state such as hover targets, drop indicators,
 * and preventing conflicting interactions while dropping.
 */
export const isTextDropping$ = signal<boolean>(false);

/**
 * Stores the last click position within the image
 *
 * Format: [x, y]
 * - x: horizontal coordinate (pixels)
 * - y: vertical coordinate (pixels)
 *
 * A value of [-1, -1] indicates no valid click has occurred yet.
 */
export const clickImageTextPosition$ = signal<number[]>([-1, -1]);
