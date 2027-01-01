import { codeOf, splitAtHidden } from '@rapid-cmi5/ui';

/** Each character that nobody sees, with the letters that follow it in the text. */
function hiddenIn(text: string) {
  const found = new Map<string, string[]>();
  splitAtHidden(text).forEach((part, index, parts) => {
    if (!(index % 2)) return;
    const places = found.get(part) ?? [];
    places.push(parts[index + 1].charAt(0));
    found.set(part, places);
  });
  return found;
}

/** Characters that are written with other ones, such as "&#x200B;". */
const written = /&#?\w+;|\\u[\da-f]{4}/gi;

/**
 * Returns the characters that nobody sees and that both texts have at the same
 * places. A language can need these. All other ones are a change or came with one.
 */
export function sharedHidden(before = '', after = '') {
  if (before.match(written)?.join() !== after.match(written)?.join()) return '';
  const others = hiddenIn(after);
  return [...hiddenIn(before)]
    .filter(
      ([character, places]) =>
        places.sort().join() === others.get(character)?.sort().join(),
    )
    .map(([character]) => character)
    .join('');
}

/** Writes the codes of all characters that nobody sees, except for the shared ones. */
export const writeCodes = (text: string, shared = '') =>
  splitAtHidden(text)
    .map((part, index) =>
      index % 2 && !shared.includes(part) ? codeOf(part) : part,
    )
    .join('');
