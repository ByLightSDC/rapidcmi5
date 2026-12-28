const octet = '(?:\\d|[1-9]\\d|1\\d\\d|2[0-4]\\d|25[0-5])';

/** This computer, in the only spellings that may follow "http://". */
const localHttp = new RegExp(
  `^http://(?:localhost|127(?:\\.${octet}){3}|\\[::1\\])(?::\\d+)?(?:[/?#]|$)`,
  'i',
);

/**
 * Tells whether data may be sent to the server of this address. That needs
 * HTTPS, except for this computer itself. The parser turns other spellings,
 * such as numbers and encoded names, into a local host, so the address is
 * checked as it was typed.
 */
export function isAllowedServer(address: string): boolean {
  try {
    const { protocol, username, password } = new URL(address);
    return (
      !username &&
      !password &&
      (protocol === 'https:' || localHttp.test(address))
    );
  } catch {
    // An address that cannot be read has no server.
    return false;
  }
}

/**
 * Tells whether an address seems to hold a user name or a password. A password
 * that was not encoded may hold a slash, and then the parser takes its first
 * part for the server. So every "@" after a user counts, and only one that
 * starts a part of the path, such as "/@team", does not.
 */
export function hasCredentials(text: string): boolean {
  return /^https?:\/\/(?:@|.*[^/]@)/is.test(text.trim());
}

/**
 * Reads the address of a server, with or without a path. A problem never
 * repeats the text, because the text may hold a password.
 */
export function readServerAddress(
  text: string,
): { url: URL } | { problem: string } {
  const address = text.trim();
  if (!/^https?:\/\//i.test(address)) {
    return { problem: 'Must start with https://' };
  }
  if (hasCredentials(address)) {
    return { problem: 'Remove the user name and password from the URL.' };
  }
  // The parser drops line breaks and reads "\" as "/", so what the author sees
  // would not be the address that is used.
  if (/[\s\\\p{Cc}]/u.test(address)) {
    return { problem: 'Remove spaces and backslashes from the URL.' };
  }
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    // The parser gives no reason that helps an author.
    return { problem: 'This is not a valid URL.' };
  }
  if (!isAllowedServer(address)) {
    return { problem: 'Must start with https://' };
  }
  return /[?#]/.test(address)
    ? { problem: 'Remove the part of the URL from "?" or "#" on.' }
    : { url };
}

/** Returns the origin of an address that may be used, also without a path. */
export function serverOf(text: string): string | undefined {
  const read = readServerAddress(text);
  return 'url' in read ? read.url.origin : undefined;
}

/**
 * Returns the origin of the remote of a project. Its address may name a user,
 * as some Git hosts write it, because that does not change where a request
 * goes. An address with a password has no server here.
 */
export function serverOfRemote(text: string): string | undefined {
  const user = /^(https?:\/\/)(?:(?!%3a)[^\s:/\\@?#])+@/i;
  return serverOf(text.trim().replace(user, '$1'));
}
