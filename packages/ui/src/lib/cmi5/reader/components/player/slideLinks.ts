import { isSlideAddress } from '@rapid-cmi5/cmi5-build-common';
import { elementIn } from '../../../mdx/plugins/shared/slideElement';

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

/** An address without a site of its own belongs to the page that shows it. */
const isRelative = (address: string) =>
  ['http://page.invalid', 'https://page.invalid'].some(
    (page) => new URL(address, page).hostname === 'page.invalid',
  );

/** Shows a place on the slide as the browser does for a link to it. */
function showPlace(slide: Element | null, address: string) {
  let id = address.slice(1);
  try {
    id = decodeURIComponent(id);
  } catch {
    // The browser also looks for the text as it was written.
  }
  const place = elementIn(slide, id);
  if (place) {
    if (!place.hasAttribute('tabindex') && place.tabIndex < 0)
      place.tabIndex = -1;
    place.focus({ preventScroll: true });
    place.scrollIntoView();
  } else if (!id || id.toLowerCase() === 'top') slide?.scrollIntoView();
}

const withoutPlace = (address: string) => address.split('#', 1)[0];

/**
 * Lets a clicked link of a slide open a new window when it leaves the lesson.
 *
 * The browser then follows the link itself, so its keys, downloads and links to
 * a place on the slide work as usual. A link that opens no page does nothing.
 *
 * A host whose page is not the lesson gives openFile. Links without a site of
 * their own then never reach the browser, because they would open that host.
 */
export function prepareSlideLink(
  event: Pick<Event, 'target' | 'preventDefault'>,
  openFile?: (address: string, save: boolean) => void,
) {
  const link = event.target instanceof Element && findLink(event.target);
  if (!link) return;
  const url = readAddress(getAddress(link) ?? '');
  if (!url) {
    // The browser would leave the lesson for an empty page.
    event.preventDefault();
    return;
  }

  const isDownload = link.hasAttribute('download');
  if (!isSlideAddress(getAddress(link) ?? '')) {
    const isFile = ['data:', 'blob:'].includes(url.protocol) && isDownload;
    if (!isFile) event.preventDefault();
    return;
  }
  const address = (getAddress(link) ?? '').trim();
  if (openFile && isRelative(address)) {
    event.preventDefault();
    if (address.startsWith('#'))
      showPlace(link.closest('[data-reader-slide]'), address);
    else openFile(address, isDownload);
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
  const root = link.closest('[data-reader-slide]') ?? link.parentElement;
  const frames = Array.from(root?.querySelectorAll('iframe') ?? []);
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
