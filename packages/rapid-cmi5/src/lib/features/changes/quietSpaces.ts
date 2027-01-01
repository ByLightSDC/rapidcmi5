import type { Node, Root, Text } from 'mdast';

/** A part of a source that is left out, or written in another way. */
export interface SourceEdit {
  start: number;
  end: number;
  text: string;
}

/** Returns a reader of the source with the edits made. */
export function withEdits(source: string, edits: readonly SourceEdit[]) {
  const sorted = [...edits].sort((a, b) => a.start - b.start);
  return (start: number, end: number) => {
    let result = '',
      from = start;
    for (const edit of sorted) {
      if (edit.start < from || edit.end > end) continue;
      result += source.slice(from, edit.start) + edit.text;
      from = edit.end;
    }
    return result + source.slice(from, end);
  };
}

const spaceSigns = [' ', '\t', '&#x20;', '&#32;'];

/** Finds the spaces at the end of a line, and how many characters they are. */
function endSpaces(line: string) {
  let end = line.length,
    count = 0;
  for (;;) {
    const sign = spaceSigns.find((space) => line.endsWith(space, end));
    // A backslash before a sign makes it ordinary text.
    if (!sign || line[end - sign.length - 1] === '\\') return { end, count };
    end -= sign.length;
    count++;
  }
}

const childrenOf = (node: Node): Node[] =>
  'children' in node && Array.isArray(node.children) ? node.children : [];
const isText = (node: Node): node is Text => node.type === 'text';

/**
 * Leaves out the spaces and blank lines of a slide that change nothing on it:
 * spaces at the end of a line, and more or fewer blank lines between two blocks
 * or beside the first and last line of a container. Everything else stays, also
 * the blank line that makes two paragraphs. Returns the edits that leave them out.
 */
export function quietSpaces(tree: Root, source: string) {
  const edits: SourceEdit[] = [];

  /** Gives a gap between two blocks one spelling. Anything but spaces stays. */
  function gap(start: number, end: number, text: string) {
    const spaces = source.slice(start, Math.max(start, end));
    const line = spaces.lastIndexOf('\n');
    if (line < 0 || spaces.trim()) return;
    // The spaces before the next block can give it another meaning.
    edits.push({ start, end: start + line + 1, text });
  }

  function trimText(node: Text, isLast: boolean) {
    const start = node.position?.start.offset;
    if (start === undefined) return;
    const lines = source.slice(start, node.position?.end.offset).split('\n');
    const drawn = node.value.split('\n');
    if (lines.length !== drawn.length) return;
    let at = start;
    lines.forEach((text, i) => {
      const line = text.endsWith('\r') ? text.slice(0, -1) : text;
      const { end, count } = endSpaces(line);
      if (count && (isLast || i < lines.length - 1)) {
        edits.push({ start: at + end, end: at + line.length, text: '' });
        // The reader has already dropped ordinary spaces before a line break.
        for (let left = count; left && /[ \t]$/.test(drawn[i]); left--)
          drawn[i] = drawn[i].slice(0, -1);
      }
      at += text.length + 1;
    });
    node.value = drawn.join('\n');
  }

  function visit(node: Node) {
    const children = childrenOf(node);
    const places = children.map(({ position }) => ({
      start: position?.start.offset ?? 0,
      end: position?.end.offset ?? 0,
    }));
    const first = places[0],
      last = places[places.length - 1];
    if (node.type === 'root' || node.type === 'containerDirective') {
      const start = node.position?.start.offset ?? 0,
        end = node.position?.end.offset ?? source.length;
      if (first && node.type === 'root') gap(0, first.start, '');
      else if (first) {
        const line = source.indexOf('\n', start);
        if (line >= 0) gap(line, first.start, '\n');
      }
      places.slice(1).forEach((place, i) => {
        gap(places[i].end, place.start, '\n\n');
      });
      if (last && node.type === 'root') gap(last.end, source.length, '');
      else if (last) gap(last.end, source.lastIndexOf('\n', end) + 1, '\n');
    }
    const isLine = node.type === 'paragraph' || node.type === 'heading';
    // The reader drops ordinary spaces after the last word of a paragraph.
    const end = node.position?.end.offset ?? 0;
    if (
      node.type === 'paragraph' &&
      last &&
      !source.slice(last.end, end).trim()
    )
      edits.push({ start: last.end, end, text: '' });
    children.forEach((child, i) => {
      if (isText(child)) trimText(child, isLine && i === children.length - 1);
      else visit(child);
    });
  }

  // These parts of HTML can show every space that they hold.
  if (!/<(?:pre|textarea)\b|white-space/i.test(source)) visit(tree);
  return edits;
}
