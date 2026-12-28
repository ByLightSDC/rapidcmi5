/** Neighbouring lines that both versions share, or that differ between them. */
export interface TextRun {
  readonly left: string;
  readonly right: string;
  /** How many lines differ, or 0 for shared lines. A changed line counts once. */
  readonly lines: number;
}

// A longer rewrite is marked as a whole, which never hides a difference.
const largestTable = 4_000_000;

const linesOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
const content = (line: string) => line.replace(/\r?\n$/, '');

/** Pairs the positions of the lines that both versions have in the same order. */
function sharedLines(a: string[], b: string[]) {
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
  if (rows * columns <= largestTable) {
    // Each cell holds the length of the longest shared sequence from there on.
    const width = columns + 1;
    const longest = new Uint32Array((rows + 1) * width);
    for (let row = rows - 1; row >= 0; row--) {
      for (let column = columns - 1; column >= 0; column--) {
        const cell = row * width + column;
        longest[cell] =
          a[start + row] === b[start + column]
            ? longest[cell + width + 1] + 1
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
  }
  for (; end > 0; end--) pairs.push([a.length - end, b.length - end]);
  return pairs;
}

export function compareText(left: string, right: string) {
  const a = linesOf(left);
  const b = linesOf(right);
  const runs: TextRun[] = [];
  function add(leftLines: string[], rightLines: string[], lines: number) {
    if (leftLines.length || rightLines.length)
      runs.push({
        left: leftLines.join(''),
        right: rightLines.join(''),
        lines,
      });
  }
  let lineBreaks = false;
  let [fromA, fromB, nextA, nextB] = [0, 0, 0, 0];
  for (const [atA, atB] of [
    ...sharedLines(a.map(content), b.map(content)),
    [a.length, b.length],
  ]) {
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
  // Only the break at the end of the text can be left when no line differs.
  return { runs, lines, lineBreaks: lineBreaks || (!lines && left !== right) };
}
