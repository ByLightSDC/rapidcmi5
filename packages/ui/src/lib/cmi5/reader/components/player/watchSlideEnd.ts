/** The height of the header and of a bar with one row, as a wide window has them. */
const usualLostHeight = 131;

/**
 * Tells when the end of a slide comes into view or leaves it.
 *
 * In the player frame the header and the bottom bar take height from the slide. An end
 * that lies as far below the slide as this lost height still counts, so a slide counts
 * at the same scroll position with and without the frame. A long message or a notice
 * takes more height, which does not count, because it would hide the last lines of the
 * slide. An LMS may show the lesson taller than the window. The lost height therefore
 * only applies while the bar is in view, and an end inside the slide has to be seen
 * itself.
 *
 * @param slide the element of the frame that scrolls, or null without a frame
 * @param bar the slide controls in the bottom bar, or null without a frame
 */
export function watchSlideEnd(
  end: HTMLElement,
  slide: HTMLElement | null,
  bar: HTMLElement | null,
  onChange: (isInView: boolean) => void,
): () => void {
  let isSeen = false;
  let isBarInView = false;
  let isBelowSlide = false;
  let told: boolean | undefined;
  const watch = (
    element: HTMLElement,
    keep: (isIntersecting: boolean) => void,
    options?: IntersectionObserverInit,
  ) => {
    const observer = new IntersectionObserver((entries) => {
      keep(Boolean(entries[entries.length - 1]?.isIntersecting));
      const next = isSeen || (isBarInView && isBelowSlide);
      if (next !== told) onChange((told = next));
    }, options);
    observer.observe(element);
    return observer;
  };

  // No explicit root: the viewport, clipped by every scrolling ancestor,
  // so this works whichever element ends up being the scroller.
  const ends = watch(end, (isIn) => (isSeen = isIn));
  if (!slide || !bar) return () => ends.disconnect();

  const bars = watch(bar, (isIn) => (isBarInView = isIn));
  let below: IntersectionObserver | undefined;
  let margin: string | undefined;
  const measure = () => {
    const height = slide.offsetHeight;
    const lost = Math.min(window.innerHeight - height, usualLostHeight);
    const next = `-${height}px 0px ${lost}px`;
    if (next === margin) return;
    margin = next;
    below?.disconnect();
    below = watch(end, (isIn) => (isBelowSlide = isIn), {
      root: slide,
      rootMargin: next,
    });
  };
  measure();
  const sizes = new ResizeObserver(measure);
  sizes.observe(slide);
  window.addEventListener('resize', measure);
  return () => {
    [ends, bars, below, sizes].forEach((observer) => observer?.disconnect());
    window.removeEventListener('resize', measure);
  };
}
