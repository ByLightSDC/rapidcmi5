/** These characters mean the same in an address with and without an escape. */
const isUnreserved = (character: string) => /[\w.~-]/.test(character);

const normalizeEscapes = (path: string) =>
  path.replace(/%([\da-f]{2})/gi, (escape, code) => {
    const character = String.fromCharCode(parseInt(code, 16));
    return isUnreserved(character) ? character : escape.toUpperCase();
  });

const normalize = (address: string, baseAddress: string) => {
  const url = new URL(address, baseAddress);
  // A secure page sends nothing to another computer without encryption. If the
  // browser lets it ask an http address there, it asks the https address instead.
  if (new URL(baseAddress).protocol === 'https:' && url.protocol === 'http:') {
    url.protocol = 'https:';
  }
  url.searchParams.sort();
  return `${url.origin}${normalizeEscapes(url.pathname)}?${url.searchParams}`;
};

/**
 * Tells if two addresses lead to the same place, however they are written. One
 * can be relative to the page, name the default port, escape other characters or
 * have its query in another order.
 */
export const isSameAddress = (
  first: string,
  second: string,
  baseAddress: string,
): boolean => normalize(first, baseAddress) === normalize(second, baseAddress);
