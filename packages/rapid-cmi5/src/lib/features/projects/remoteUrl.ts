/** A repository URL that may be used. Its origin is the server that gets the sign-in. */
export interface UsableRemote {
  origin: string;
  /** The URL in the form that Git receives. */
  url: string;
}

/**
 * Tells whether data may be sent to the server of this URL. That needs HTTPS,
 * except for this computer itself. It looks at the parsed host, so a name such
 * as localhost.example.com does not pass.
 */
export function isAllowedServer({ protocol, hostname }: URL): boolean {
  return (
    protocol === 'https:' ||
    (protocol === 'http:' &&
      /^(?:localhost|127\.\d+\.\d+\.\d+|\[::1\])$/.test(hostname))
  );
}

/**
 * Checks the URL of a remote repository. A problem never repeats the text,
 * because the text may hold a password.
 */
export function checkRemoteUrl(
  text: string,
): UsableRemote | { problem: string } {
  const address = text.trim();
  if (!/^https?:\/\//i.test(address)) {
    return { problem: 'Must start with https://' };
  }
  // A password that was not encoded may hold a slash, and then the parser takes
  // its first part for the server. So every "@" after a user is refused, and
  // only one that starts a part of the path, such as "/@team", is not.
  if (/^https?:\/{2,}(?:@|.*[^/]@)/is.test(address)) {
    return {
      problem:
        'Remove the user name and password from the URL. Sign-in has its own fields under Advanced.',
    };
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
  if (!isAllowedServer(url)) return { problem: 'Must start with https://' };
  if (/[?#]/.test(address)) {
    return { problem: 'Remove the part of the URL from "?" or "#" on.' };
  }
  return url.pathname === '/'
    ? { problem: 'Add the path of the repository after the server name.' }
    : { origin: url.origin, url: url.href };
}

/**
 * Returns what is wrong with a branch name, or undefined when Git accepts it.
 * These are the rules of "git check-ref-format --branch".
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
  return isRefused ? 'Git does not accept this branch name.' : undefined;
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
