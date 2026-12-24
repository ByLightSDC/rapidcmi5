/** A repository URL that may be used. Its origin is the server that gets the sign-in. */
interface UsableRemote {
  origin: string;
  /** The URL in the form that Git receives. */
  url: string;
}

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

const credentialsProblem =
  'Remove the user name and password from the URL. Sign-in has its own fields under Advanced.';

/** Reads the address of a server, with or without the path of a repository. */
function readAddress(text: string): { url: URL } | { problem: string } {
  const address = text.trim();
  if (!/^https?:\/\//i.test(address)) {
    return { problem: 'Must start with https://' };
  }
  if (hasCredentials(address)) return { problem: credentialsProblem };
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

/**
 * Tells whether a URL seems to hold a user name or a password. A password that
 * was not encoded may hold a slash, and then the parser takes its first part
 * for the server. So every "@" after a user counts, and only one that starts a
 * part of the path, such as "/@team", does not.
 */
export function hasCredentials(text: string): boolean {
  return /^https?:\/\/(?:@|.*[^/]@)/is.test(text.trim());
}

/** Returns the origin of an address that may be used, also without a path. */
export function serverOf(text: string): string | undefined {
  const read = readAddress(text);
  return 'url' in read ? read.url.origin : undefined;
}

/**
 * Checks the URL of a remote repository. A problem never repeats the text,
 * because the text may hold a password.
 */
export function checkRemoteUrl(
  text: string,
): UsableRemote | { problem: string } {
  const read = readAddress(text);
  if ('problem' in read) return read;
  const { origin, pathname, href } = read.url;
  return pathname === '/'
    ? { problem: 'Add the path of the repository after the server name.' }
    : { origin, url: href };
}

/**
 * Returns what is wrong with a branch name, or undefined when it can be used.
 * The rules are those of Git and a little stricter: "@", which Git reads as
 * HEAD, and every kind of space are refused too.
 */
export function branchProblem(branch: string): string | undefined {
  if (branch.startsWith('-')) {
    return 'A branch name cannot start with a hyphen.';
  }
  if (/[\s~^:?*[\\\p{Cc}]/u.test(branch)) {
    return 'A branch name cannot hold spaces or any of ~ ^ : ? * [ \\';
  }
  const parts = branch.split('/');
  const isRefused =
    branch === '@' ||
    branch === 'HEAD' ||
    branch.endsWith('.') ||
    branch.includes('..') ||
    branch.includes('@{') ||
    parts.some(
      (part) => !part || part.startsWith('.') || part.endsWith('.lock'),
    );
  return isRefused ? 'This branch name cannot be used.' : undefined;
}

const browserActions = {
  clone: 'cloning',
  push: 'pushing to it',
  pull: 'pulling from it',
};

/**
 * Says that the server of a remote gave no answer in a browser. The browser
 * does not tell a refused origin from a dead network, so the text says "may"
 * and does not blame the sign-in. Clone, Push and Pull all use this text.
 */
export function browserUnreachableText(
  action: keyof typeof browserActions,
  host: string,
): string {
  return `Couldn't reach ${host}. This server may not allow ${browserActions[action]} from a browser. Check your connection, or use the desktop app.`;
}

/** The same for a clone or a pull in the desktop app, which has no such limit. */
export function desktopUnreachableText(host: string): string {
  return `Couldn't reach ${host}. Check your connection and the repository URL.`;
}
