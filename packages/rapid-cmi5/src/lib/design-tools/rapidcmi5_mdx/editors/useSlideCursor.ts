import { type RefObject, useEffect } from 'react';
import { useDispatch, useSelector } from 'react-redux';
import type { TextPlace } from '../../../state/dialogs/CourseBuilderTypes';
import { setSlideCursor } from '../../../state/store/courseBuilderReducer';
import type { RootState } from '../../../state/store/store';

/** Fewer equal letters around a place than this could be anywhere on the slide. */
const leastEqual = 6;
const wait = 60;
const mostTries = 25;
const authorActions = ['pointerdown', 'keydown', 'wheel', 'paste'];

const outside =
  'button, select, style, svg, [role=toolbar], [role=tablist] [aria-selected=false], .cm-gutters';

/** Finds the text around a place among the words that the editor shows. */
export function findTextPlace(root: Element, { before, after }: TextPlace) {
  const parts: { node: Node; start: number }[] = [];
  let text = '';
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const words = node.textContent?.replace(/\s/g, '');
    if (!words || node.parentElement?.closest(outside)) continue;
    parts.push({ node, start: text.length });
    text += words;
  }
  let place = 0,
    equal = 0;
  for (let at = 0; at <= text.length; at++) {
    let left = 0,
      right = 0;
    while (left < before.length && text[at - left - 1] === before.at(-left - 1))
      left++;
    while (right < after.length && text[at + right] === after[right]) right++;
    if (left + right <= equal) continue;
    equal = left + right;
    place = at;
  }
  if (equal < Math.min(leastEqual, before.length + after.length)) return null;
  const part = parts.filter(({ start }) => start <= place).pop();
  if (!part) return null;
  // The place counts letters without spaces, and the node has them.
  const shown = part.node.textContent ?? '';
  let offset = 0;
  for (let left = place - part.start; offset < shown.length; offset++) {
    if (!shown[offset].trim()) continue;
    if (!left) break;
    left--;
  }
  return { node: part.node, offset, equal };
}

/** Whether a part is drawn. A closed section keeps its room, but is hidden. */
const isVisible = (part: Element | null) =>
  !!part?.checkVisibility({ visibilityProperty: true });

/** Opens the tab, step or fold that hides a part of the slide. */
function reveal(node: Node) {
  for (
    let part = node.parentElement;
    part && !isVisible(part);
    part = part.parentElement
  ) {
    const control =
      part.id &&
      document.querySelector<HTMLElement>(
        `[aria-controls="${CSS.escape(part.id)}"]`,
      );
    if (!control || control.getAttribute('aria-expanded') === 'true') continue;
    control.click();
  }
}

/**
 * Puts the cursor at the place that the author came for, once the blocks of the
 * slide are there. It stays at the start when the author acts first, or when the
 * text around the place cannot be found.
 */
export function useSlideCursor(
  container: RefObject<HTMLElement | null>,
  isShown: boolean,
) {
  const dispatch = useDispatch();
  const place = useSelector(
    (state: RootState) => state.courseBuilder.slideCursor,
  );
  // The author can also act before the slide is shown.
  useEffect(() => {
    if (!place) return undefined;
    const stop = () => {
      dispatch(setSlideCursor(undefined));
    };
    for (const name of authorActions) window.addEventListener(name, stop, true);
    return () => {
      for (const name of authorActions)
        window.removeEventListener(name, stop, true);
    };
  }, [dispatch, place]);
  useEffect(() => {
    if (!place || !isShown) return undefined;
    let tries = 0,
      best = -1;
    const stop = () => {
      dispatch(setSlideCursor(undefined));
    };
    const timer = setInterval(() => {
      const root = container.current?.querySelector(
        '.mdxeditor-root-contenteditable',
      );
      if ('question' in place) {
        const card = root?.querySelectorAll('[data-question-card]')[place.card];
        const count = Number(card?.getAttribute('data-question-card'));
        if (!card || count <= place.question) {
          if (++tries >= mostTries) stop();
          return;
        }
        if (!isVisible(card)) {
          if (++tries >= mostTries) return stop();
          return reveal(card);
        }
        // The accordion clips its contents until the opening transition ends.
        if (
          card.closest('.MuiCollapse-root:not(.MuiCollapse-entered)') &&
          ++tries < mostTries
        )
          return;
        card.dispatchEvent(
          new CustomEvent('show-question', { detail: place.question }),
        );
        card.scrollIntoView({ block: 'start' });
        return stop();
      }
      const found = root && findTextPlace(root, place);
      const equal = found?.equal ?? 0;
      const isLast = ++tries >= mostTries;
      // Blocks with an editor of their own come later and can fit better.
      if ((!found || equal > best) && !isLast) {
        best = equal;
        return;
      }
      if (!found) return stop();
      if (!isVisible(found.node.parentElement) && !isLast)
        return reveal(found.node);
      found.node.parentElement
        ?.closest<HTMLElement>('[contenteditable=true]')
        ?.focus({ preventScroll: true });
      document.getSelection()?.collapse(found.node, found.offset);
      found.node.parentElement?.scrollIntoView({ block: 'center' });
      return stop();
    }, wait);
    return () => clearInterval(timer);
  }, [container, dispatch, isShown, place]);
}
