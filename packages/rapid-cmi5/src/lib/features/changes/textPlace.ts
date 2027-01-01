import type { TextPlace } from '../../state/dialogs/CourseBuilderTypes';

const contextLength = 80;

/** The text of the page around a change, so that the editor can find the same place. */
export function placeOfChange(page: Element, mark: Element): TextPlace {
  // The new text has no removed words. Of removed ones, the place they were at counts.
  const isRemoved = mark.closest('del') !== null;
  // A moved text has its label at the end, and its place is where it starts.
  const target =
    (!mark.matches('mark, del') && mark.closest('[data-change-line=moved]')) ||
    mark;
  // The editor shows a diagram as its drawing, so its code is not text there.
  const ignored =
    '[data-spoken], [data-change-bar], [data-diagram], svg, style, del, button';
  // A removed picture or table has its name above it, and none of its words marked.
  const isGone = (part: Element) =>
    !!part
      .closest('[data-change-line=removed]')
      ?.querySelector(':scope > [data-change]:not(del)');
  let before = '',
    after = '';
  const walker = document.createTreeWalker(page, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (!parent) continue;
    const isInMark = target.contains(node);
    if (
      isInMark
        ? isRemoved || parent.closest('[data-spoken], [data-diagram], del')
        : parent.closest(ignored) || isGone(parent)
    )
      continue;
    const text = (node.textContent ?? '').replace(/\s/g, '');
    const isBefore =
      !isInMark &&
      !!(
        target.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_PRECEDING
      );
    if (isBefore) before = (before + text).slice(-contextLength);
    else after += text;
    if (after.length >= contextLength) break;
  }
  return { before, after: after.slice(0, contextLength) };
}
