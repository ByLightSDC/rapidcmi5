/** How many levels the parts of an answer can have. No answer for a reader comes near it. */
const maxLevels = 100;
const listSign = String.raw`(?:[*+-]|\d{1,9}[.)])[ \t]`;
/** Quotes and lists that open in one line, or a list that is indented that far. */
const deepBlock = new RegExp(
  String.raw`^(?:(?:[ \t]*(?:>|${listSign})){${maxLevels}}|[ \t]{${2 * maxLevels},}${listSign})`,
  'm',
);
/** The signs around emphasis and links, or the end of a paragraph. */
const inlineSigns = /\n[ \t]*\n|(?<=(\S?))(\*+|_+|~+|\[|\])(?=(\S?))/g;
const punctuation = /[\p{P}\p{S}]/u;

/** Whether a sign stands before a word, as Markdown reads it. The other way round it stands after one. */
const isBefore = (near: string, far: string) =>
  near !== '' && (!punctuation.test(near) || !far || punctuation.test(far));

/**
 * Tells whether the parts of a text lie so deep in each other that the parser
 * could fail, or take the whole page with it. The text is only looked through here.
 */
export function isNestedTooDeeply(text: string) {
  if (deepBlock.test(text)) return true;
  let level = 0;
  for (const [sign, before = '', run, after = ''] of text.matchAll(
    inlineSigns,
  )) {
    const opens = run === '[' || (run !== ']' && isBefore(after, before));
    const closes = run === ']' || (run !== '[' && isBefore(before, after));
    if (!run) level = 0;
    // A sign that can do both ends what is open.
    else if (closes && level) level = Math.max(0, level - sign.length);
    else if (opens) level += sign.length;
    if (level > maxLevels) return true;
  }
  return false;
}
