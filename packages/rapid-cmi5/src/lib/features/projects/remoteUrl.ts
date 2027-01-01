import { readServerAddress } from '@rapid-cmi5/cmi5-build-common';

export {
  hasCredentials,
  isAllowedServer,
  serverOf,
} from '@rapid-cmi5/cmi5-build-common';

/** A repository URL that may be used. Its origin is the server that gets the sign-in. */
interface UsableRemote {
  origin: string;
  /** The URL in the form that Git receives. */
  url: string;
}

/**
 * Checks the URL of a remote repository. A problem never repeats the text,
 * because the text may hold a password.
 */
export function checkRemoteUrl(
  text: string,
): UsableRemote | { problem: string } {
  const read = readServerAddress(text);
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
