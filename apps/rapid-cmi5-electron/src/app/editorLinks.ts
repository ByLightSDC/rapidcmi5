import { editorAddress, isEditorPage } from './editorPage';

/** Only the editor entry point and a reload of its current route stay in the window. */
export function isEditorNavigation(
  address: string,
  current: string,
  packaged: boolean,
): boolean {
  if (!isEditorPage(address, packaged)) return false;
  if (packaged) return true;

  const url = new URL(address);
  const entry = new URL(editorAddress(false));
  // An object URL can share the development server's origin.
  return (
    url.protocol === entry.protocol &&
    !url.username &&
    !url.password &&
    (url.pathname === entry.pathname ||
      (entry.pathname === '/' && url.pathname === '/index.html') ||
      (URL.canParse(current) && url.pathname === new URL(current).pathname))
  );
}

/** Returns the parsed address for the system browser or mail program. */
export function outsideLink(address: unknown, allowMail = true): string | null {
  if (typeof address !== 'string' || !URL.canParse(address)) return null;
  const url = new URL(address);
  if (url.username || url.password) return null;
  if (url.protocol === 'http:' || url.protocol === 'https:')
    return /^https?:\/\/[^/\\]/i.test(address) ? url.href : null;
  if (
    allowMail &&
    url.protocol === 'mailto:' &&
    !url.host &&
    (url.pathname || url.search)
  )
    return url.href;
  return null;
}

/**
 * Returns the origin of a player that runs on this computer. The page chooses
 * the address, so a course never goes to another computer.
 */
export function playerOrigin(address: unknown): string {
  const link = outsideLink(address, false);
  if (!link) throw new Error('Enter an HTTP or HTTPS address for the player.');
  const { hostname, origin } = new URL(link);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(hostname))
    throw new Error(
      'The desktop app sends a course only to a player on this computer. Enter an address that starts with http://localhost.',
    );
  return origin;
}
