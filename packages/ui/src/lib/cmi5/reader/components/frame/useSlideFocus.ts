import { RefObject, useContext, useEffect } from 'react';
import { FramePlacesContext } from './FramePlaces';

/**
 * Moves the focus to the main landmark when the slide changes, so that a screen
 * reader starts at its top.
 */
export function useSlideFocus(slide: number, main: RefObject<HTMLElement>) {
  const hadSlideFocus = useContext(FramePlacesContext)?.hadSlideFocus;

  useEffect(() => {
    // The content of a new slide is mounted a moment later than the slide.
    const id = setTimeout(() => {
      // The lesson is mounted again when a lab arrives. The slide is still the same
      // then, so the focus stays with a learner who is in the list or the header.
      if (hadSlideFocus?.current && document.activeElement !== document.body) {
        return;
      }
      // An open dialog would take the focus back, but not to the field in it.
      if (
        document.activeElement?.matches('[role="dialog"] :is(input, textarea)')
      ) {
        return;
      }
      if (hadSlideFocus) hadSlideFocus.current = true;
      // The landmark stands before everything in the slide that takes the focus. An
      // element inside it would put the slide controls behind the learner. Without
      // preventScroll the page would jump.
      main.current?.focus({ preventScroll: true });
    }, 150);
    return () => clearTimeout(id);
  }, [slide, main, hadSlideFocus]);
}
