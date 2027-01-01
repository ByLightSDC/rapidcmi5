// These characters are invisible or change the reading direction, so a text
// could show something else than it holds. Only an emoji may choose its style
// and join its parts with two of them.
const emoji = '[\\p{Extended_Pictographic}\\p{Emoji_Modifier}]';
const hiddenCharacters = new RegExp(
  `(?![\\r\\n\\t])(?!(?<=${emoji})\\u{FE0F})` +
    `(?!(?<=${emoji}\\u{FE0F}?)\\u{200D}\\p{Extended_Pictographic})` +
    '([\\p{Cc}\\p{Cf}\\p{Zl}\\p{Zp}\\p{Default_Ignorable_Code_Point}\\u{2800}])',
  'u',
);

/** Splits a text at each character that nobody would see. These are at the odd places. */
export const splitAtHidden = (text: string) => text.split(hiddenCharacters);

/** Writes the code of a character in place of it. */
export const codeOf = (character: string) =>
  `[U+${character.codePointAt(0)?.toString(16).toUpperCase().padStart(4, '0')}]`;
