import type { LabRect } from './labTypes';

export type LabSpace = { width: number; height: number; headerBottom?: number };

const edge = 8;
const minWidth = 372;
const minHeight = 340;

const between = (value: number, low: number, high: number) =>
  Math.max(low, Math.min(high, value));

/** The nearest place that keeps the whole window inside the space. */
export function fitRect(rect: LabRect, space: LabSpace): LabRect {
  const width = Math.max(
    0,
    Math.min(space.width - 2 * edge, Math.max(minWidth, rect.width)),
  );
  const height = Math.max(
    0,
    Math.min(space.height - 2 * edge, Math.max(minHeight, rect.height)),
  );
  return {
    x: between(rect.x, edge, space.width - width - edge),
    y: between(rect.y, edge, space.height - height - edge),
    width,
    height,
  };
}

/** The first place of a floating window, on the right so that the text stays readable. */
export function startRect(space: LabSpace): LabRect {
  const width = Math.min(650, Math.round(space.width * 0.47));
  return fitRect(
    {
      x: space.width - Math.max(minWidth, width) - 24,
      y: space.headerBottom ? space.headerBottom + edge : 26,
      width,
      height: Math.round(space.height * 0.75),
    },
    space,
  );
}

export type RectChange = (
  rect: LabRect,
  dx: number,
  dy: number,
  space: LabSpace,
) => LabRect;

export const moveRect: RectChange = (rect, dx, dy, space) =>
  fitRect({ ...rect, x: rect.x + dx, y: rect.y + dy }, space);

/** Moves the lower right corner. The upper left one stays where it is. */
export const sizeRect: RectChange = (rect, dx, dy, space) =>
  fitRect(
    {
      ...rect,
      width: Math.min(space.width - rect.x - edge, rect.width + dx),
      height: Math.min(space.height - rect.y - edge, rect.height + dy),
    },
    space,
  );
