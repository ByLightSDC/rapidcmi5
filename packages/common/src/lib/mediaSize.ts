/**
 * Reads a width or height. A percentage or a word such as auto is kept as it
 * is, because the number in it alone would be a size in pixels.
 */
export function parseMediaSize(value: unknown): number | string | undefined {
  if (typeof value !== 'string' || !value) {
    return undefined;
  }
  const pixels = parseInt(value, 10);
  return value.trim().endsWith('%') || Number.isNaN(pixels) ? value : pixels;
}

/** Says whether a size is a share of the width of the slide. */
export const isPercentage = (size: number | string | undefined) =>
  typeof size === 'string' && size.trim().endsWith('%');
