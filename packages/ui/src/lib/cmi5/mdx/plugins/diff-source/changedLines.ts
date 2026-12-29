import { Chunk } from '@codemirror/merge';
import { Text } from '@codemirror/state';

/** Lines that were replaced together. One of the two sides can be empty. */
interface LineChange {
  before: string[];
  after: string[];
}

// Two long texts with little in common are compared less exactly, because an
// exact comparison would hold up the page.
const limits = { scanLimit: 500, timeout: 100 };

/** The end counts the line end after the last line. */
const linesOf = (text: Text, from: number, to: number) =>
  from === to ? [] : text.slice(from, to - 1).toJSON();

/** Gives the lines that differ between two texts, whatever their line ends. */
export function getChangedLines(before: string, after: string): LineChange[] {
  const [a, b] = [before, after].map((text) =>
    Text.of(text.split(/\r\n|\r|\n/)),
  );
  return Chunk.build(a, b, limits).map(({ fromA, toA, fromB, toB }) => ({
    before: linesOf(a, fromA, toA),
    after: linesOf(b, fromB, toB),
  }));
}
