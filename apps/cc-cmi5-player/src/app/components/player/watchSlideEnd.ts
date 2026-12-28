/**
 * Tells when the end of a slide comes into view or leaves it.
 *
 * In the player frame the header and the bottom bar take height from the slide. The
 * end is then watched as if the slide still had the whole height of the window, so a
 * slide counts at the same scroll position with and without the frame. The lost height
 * is measured, because the bar grows with a long message. An LMS may show the lesson
 * taller than the window. While the bar is out of view, the end itself has to be seen.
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
  let observer: IntersectionObserver | undefined;
  const watch = (options?: IntersectionObserverInit) => {
    observer?.disconnect();
    observer = new IntersectionObserver(
      ([entry]) => onChange(Boolean(entry?.isIntersecting)),
      options,
    );
    observer.observe(end);
  };

  // No explicit root: the viewport, clipped by every scrolling ancestor,
  // so this works whichever element ends up being the scroller.
  watch();
  if (!slide || !bar) return () => observer?.disconnect();

  let isBarInView = false;
  let margin: string | undefined;
  const measure = () => {
    const next = isBarInView
      ? `0px 0px ${window.innerHeight - slide.offsetHeight}px`
      : undefined;
    if (next === margin) return;
    margin = next;
    watch(next ? { root: slide, rootMargin: next } : undefined);
  };
  const bars = new IntersectionObserver(([entry]) => {
    isBarInView = Boolean(entry?.isIntersecting);
    measure();
  });
  bars.observe(bar);
  const sizes = new ResizeObserver(measure);
  sizes.observe(slide);
  window.addEventListener('resize', measure);
  return () => {
    observer?.disconnect();
    bars.disconnect();
    sizes.disconnect();
    window.removeEventListener('resize', measure);
  };
}
