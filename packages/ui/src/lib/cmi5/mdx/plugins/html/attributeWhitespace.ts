// Match a CRLF pair, a lone CR or an LF before a possible Markdown block.
// Whitespace starts an indented or blank line. The other single characters
// mark headings, quotes, rules, HTML, fences, tables, directives or math.
// The remaining alternatives cover bullets, runs of hyphens or asterisks,
// a final line of hyphens under a heading and numbered list items.
const STARTS_BLOCK =
  /(?:\r\n|\r(?!\n)|\n)(?:[ \t\r\n#>=_<`~|:$]|[-+*]\s|-{3}|\*{3}|-+[ \t]*$|\d+[.)]\s)/;

const escapeAll = (value: string) =>
  value.replace(/[\t\n\r]/g, (character) => `&#${character.charCodeAt(0)};`);

export const escapeWhitespace = (value: string) =>
  STARTS_BLOCK.test(value) ? escapeAll(value) : value;

const inTags = (html: string, change: (value: string) => string) =>
  html.replace(/<[a-z](?:[^<>"]|"[^"]*")*>/gi, (tag) =>
    tag.replace(/"[^"]*"/g, change),
  );

export const escapeLineBreaks = (html: string) =>
  inTags(html, (text) => `"${escapeWhitespace(text.slice(1, -1))}"`);

/** A cell is written on one line, so every line break in it is a reference. */
export const escapeCellBreaks = (html: string) =>
  inTags(html, (text) => (/[\n\r]/.test(text) ? escapeAll(text) : text));
