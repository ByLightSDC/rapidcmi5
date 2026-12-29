/** Addresses that would put something other than a page in the place of the lesson. */
const refused = [
  'javascript:',
  'vbscript:',
  'data:',
  'blob:',
  'about:',
  'ws:',
  'wss:',
];

/** A link of a diagram can have its address in the older attribute of SVG. */
const getAddress = (link: Element) =>
  link.getAttribute('href') ??
  link.getAttributeNS('http://www.w3.org/1999/xlink', 'href');

/** Finds the link that the browser follows. One without an address is passed over. */
function findLink(start: Element | null) {
  let link = start?.closest('a, area');
  while (link && getAddress(link) === null)
    link = link.parentElement?.closest('a, area');
  return link;
}

/** Reads the address as the browser does, which drops spaces and line ends. */
function readAddress(address: string) {
  try {
    return new URL(address, document.baseURI);
  } catch {
    return undefined;
  }
}

const withoutPlace = (address: string) => address.split('#', 1)[0];

/**
 * Lets a clicked link of a slide open a new window when it leaves the lesson.
 *
 * The browser then follows the link itself, so its keys, downloads and links to
 * a place on the slide work as usual. A link that opens no page does nothing.
 */
export function prepareSlideLink(
  event: Pick<Event, 'target' | 'preventDefault'>,
) {
  const link = event.target instanceof Element && findLink(event.target);
  const url = link && readAddress(getAddress(link) ?? '');
  if (!link || !url) return;

  const isDownload = link.hasAttribute('download');
  if (refused.includes(url.protocol)) {
    const isFile = ['data:', 'blob:'].includes(url.protocol) && isDownload;
    if (!isFile) event.preventDefault();
    return;
  }
  if (!['http:', 'https:'].includes(url.protocol)) return;
  if (
    url.href.includes('#') &&
    withoutPlace(url.href) === withoutPlace(window.location.href)
  ) {
    link.removeAttribute('target');
    return;
  }
  // A browser downloads only files of the same site and opens others as a page.
  if (isDownload && url.origin === window.location.origin) return;
  const target = link.getAttribute('target');
  const frames = Array.from(document.querySelectorAll('iframe'));
  // The browser reads a target such as _self as its own word, never as a name.
  const isName = target && !target.startsWith('_');
  if (isName && frames.some((frame) => frame.name === target)) return;

  link.setAttribute('target', '_blank');
  const words = (link.getAttribute('rel') ?? '').split(/\s+/).filter(Boolean);
  link.setAttribute(
    'rel',
    Array.from(new Set([...words, 'noopener', 'noreferrer'])).join(' '),
  );
}
