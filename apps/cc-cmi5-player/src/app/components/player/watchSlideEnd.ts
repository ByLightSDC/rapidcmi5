/**
 * Tells when the end of a slide comes into view or leaves it.
 *
 * In the player frame the header and the bottom bar take height from the slide. The
 * end is then watched as if the slide still had the whole height of the window, so a
 * slide counts at the same scroll position with and without the frame. The lost height
 * is measured, because the bar grows with a long message.
 *
 * @param slide the element of the frame that scrolls, or null without a frame
 */
export function watchSlideEnd(
  end: HTMLElement,
  slide: HTMLElement | null,
  onChange: (isInView: boolean) => void,
): () => void {
  let observer: IntersectionObserver | undefined;
  const watch = (options?: IntersectionObserverInit) => {
    observer?.disconnect();
    observer = new IntersectionObserver(
      ([entry]) => onChange(Boolean(entry?.isIntersecting)),
      options,
    );
    observer.observe(end);
  };

  if (!slide) {
    // No explicit root: the viewport, clipped by every scrolling ancestor,
    // so this works whichever element ends up being the scroller.
    watch();
    return () => observer?.disconnect();
  }

  let lostHeight: number | undefined;
  const measure = () => {
    const height = window.innerHeight - slide.offsetHeight;
    if (height === lostHeight) return;
    lostHeight = height;
    watch({ root: slide, rootMargin: `0px 0px ${height}px` });
  };
  measure();
  const sizes = new ResizeObserver(measure);
  sizes.observe(slide);
  window.addEventListener('resize', measure);
  return () => {
    observer?.disconnect();
    sizes.disconnect();
    window.removeEventListener('resize', measure);
  };
}
