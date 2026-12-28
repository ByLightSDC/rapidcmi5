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

/** The editor opens the final web link after it has prepared the lesson. */
export function checkPlayerAddress(address: unknown) {
  if (!outsideLink(address, false))
    throw new Error('Enter an HTTP or HTTPS address for the player.');
}
