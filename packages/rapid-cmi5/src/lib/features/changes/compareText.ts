/** Neighbouring lines that both versions share, or that differ between them. */
export interface TextRun {
  readonly left: string;
  readonly right: string;
  /** How many lines differ, or 0 for shared lines. A changed line counts once. */
  readonly lines: number;
}

// Comparing more pairs of lines than this would hold up the page.
const largestTable = 4_000_000;

const linesOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const content = (line: string) => line.replace(/\r?\n$/, '');

/**
 * Pairs the positions of the lines that both versions have in the same order.
 * When not all of them fit, a line with a higher weight stays before others.
 * Returns null when the part that differs is too long to work out.
 */
export function sharedLines(
  a: string[],
  b: string[],
  largest = largestTable,
  weightOf: (line: string) => number = () => 1,
) {
  const pairs: [number, number][] = [];
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) {
    pairs.push([start, start]);
    start++;
  }
  let end = 0;
  while (
    end < Math.min(a.length, b.length) - start &&
    a[a.length - 1 - end] === b[b.length - 1 - end]
  )
    end++;
  const rows = a.length - end - start;
  const columns = b.length - end - start;
  if (rows * columns > largest) return null;
  // Each cell holds the weight of the best shared sequence from there on.
  const width = columns + 1;
  const longest = new Uint32Array((rows + 1) * width);
  for (let row = rows - 1; row >= 0; row--) {
    for (let column = columns - 1; column >= 0; column--) {
      const cell = row * width + column;
      longest[cell] =
        a[start + row] === b[start + column]
          ? longest[cell + width + 1] + weightOf(a[start + row])
          : Math.max(longest[cell + width], longest[cell + 1]);
    }
  }
  let row = 0;
  let column = 0;
  while (row < rows && column < columns) {
    const cell = row * width + column;
    if (a[start + row] === b[start + column]) {
      pairs.push([start + row++, start + column++]);
    } else if (longest[cell + width] >= longest[cell + 1]) {
      row++;
    } else {
      column++;
    }
  }
  for (; end > 0; end--) pairs.push([a.length - end, b.length - end]);
  return pairs;
}

/** Compares two texts by line, or returns null when they differ in too long a part. */
export function compareText(left: string, right: string) {
  const a = linesOf(left);
  const b = linesOf(right);
  const shared = sharedLines(a.map(content), b.map(content));
  if (!shared) return null;
  const runs: TextRun[] = [];
  function add(leftLines: string[], rightLines: string[], lines: number) {
    if (leftLines.length || rightLines.length)
      runs.push({
        left: leftLines.join(''),
        right: rightLines.join(''),
        lines,
      });
  }
  // The last line can end differently, whether or not its words are shared.
  let lineBreaks =
    !!left && !!right && left.endsWith('\n') !== right.endsWith('\n');
  let [fromA, fromB, nextA, nextB] = [0, 0, 0, 0];
  for (const [atA, atB] of [...shared, [a.length, b.length]]) {
    const lines = Math.max(atA - nextA, atB - nextB);
    if (lines) {
      add(a.slice(fromA, nextA), b.slice(fromB, nextB), 0);
      add(a.slice(nextA, atA), b.slice(nextB, atB), lines);
      [fromA, fromB] = [atA, atB];
    }
    if (a[atA]?.endsWith('\n') && b[atB]?.endsWith('\n'))
      lineBreaks ||= a[atA] !== b[atB];
    [nextA, nextB] = [atA + 1, atB + 1];
  }
  add(a.slice(fromA), b.slice(fromB), 0);
  const lines = runs.reduce((sum, run) => sum + run.lines, 0);
  return { runs, lines, lineBreaks };
}
