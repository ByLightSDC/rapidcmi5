import type { Blockquote, ListItem } from 'mdast';
import type { Directives } from 'mdast-util-directive';
import type { Position } from 'unist';

type Placed<T> = T & { position: Position };

/** A quote or a list item, which stands in front of each line of what it holds. */
export type LineParent = Placed<Blockquote | ListItem>;

/** The width of a text at the start of a line, where a tab fills up to four columns. */
const widthOf = (text: string) =>
  Array.from(text).reduce(
    (width, char) => width + (char === '\t' ? 4 - (width % 4) : 1),
    0,
  );

/** The line without what the parents put in front of it. Anything else stays. */
const withoutParents = (
  line: string,
  lineNumber: number,
  parents: LineParent[],
  widths: Map<LineParent, number>,
) => {
  let index = 0;
  let column = 0;
  // The columns that are left of a tab when a parent takes only a part of it.
  let rest = 0;
  const takeColumn = () => {
    if (rest > 0) {
      rest -= 1;
    } else if (line[index] === ' ' || line[index] === '\t') {
      rest = line[index] === '\t' ? 3 - (column % 4) : 0;
      index += 1;
    } else {
      return false;
    }
    column += 1;
    return true;
  };

  for (const parent of parents) {
    if (parent.type === 'blockquote') {
      // A line of a paragraph may leave the mark of its quote out.
      const mark = /^[ \t]*>/.exec(line.slice(index));
      if (!mark) continue;
      index += mark[0].length;
      column = widthOf(line.slice(0, index));
      rest = 0;
      takeColumn();
    } else {
      const { start } = parent.position;
      if (start.line === lineNumber) {
        const marker = /^(?:[-*+]|\d+[.)])/.exec(line.slice(start.column - 1));
        index = start.column - 1 + (marker?.[0].length ?? 0);
        column = widthOf(line.slice(0, index));
        rest = 0;
      }
      while (column < (widths.get(parent) ?? 0) && takeColumn());
    }
  }
  return ' '.repeat(rest) + line.slice(index);
};

/** The column at which the text of a list item starts, on its first line and the others. */
const textColumn = (source: string, { position: { start } }: LineParent) => {
  const offset = start.offset ?? 0;
  const before = source.slice(offset - start.column + 1, offset);
  const [, marker = '', space = '', text = ''] =
    /^([-*+]|\d+[.)])([ \t]*)(.?)/.exec(source.slice(offset)) ?? [];
  const markerEnd = widthOf(before + marker);
  const spaceEnd = widthOf(before + marker + space);
  // More than four columns are the indentation of a code block in the item.
  return text && spaceEnd - markerEnd <= 4 ? spaceEnd : markerEnd + 1;
};

/**
 * Writes a source as one word of letters, digits and underscores between two null
 * characters, which Markdown never leaves in a text. So the plugins that change text take
 * the source as a part of the text around it, but find nothing to change in it.
 */
export const protect = (typed: string) =>
  `\0${typed.replace(/[^a-z0-9]/gi, (char) => `_${char.charCodeAt(0)}_`)}\0`;

export const unprotect = (word: string) =>
  word.replace(/_(\d+)_/g, (_, code: string) =>
    String.fromCharCode(Number(code)),
  );

/** The text with the source of each protected word in its place. */
export const withTypedSources = (
  text: string,
  change = (source: string) => source,
) => text.replace(/\0(\w*)\0/g, (_, word: string) => change(unprotect(word)));

/**
 * The source of a tag as its author typed it, with its line breaks and its indentation.
 * @param source The whole text
 * @param node The tag
 * @param parents The quotes and list items around the tag, from the outside in
 */
export const typedSource = (
  source: string,
  { type, position: { start, end } }: Placed<Directives>,
  parents: LineParent[],
) => {
  const widths = new Map(
    parents
      .filter((parent) => parent.type === 'listItem')
      .map((parent) => [parent, textColumn(source, parent)]),
  );
  const isInline = type === 'textDirective';
  const lineStart = (start.offset ?? 0) - start.column + 1;
  return source
    .slice(isInline ? start.offset : lineStart, end.offset)
    .split(/\r\n|\r|\n/)
    .map((line, index) =>
      // The first line of an inline tag starts at the tag itself.
      isInline && index === 0
        ? line
        : withoutParents(line, start.line + index, parents, widths),
    )
    .join('\n');
};
