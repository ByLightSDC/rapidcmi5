import { RefObject, useContext, useEffect } from 'react';
import {
  DEFAULT_SLIDE_DWELL_SECONDS,
  type CourseAU,
} from '@rapid-cmi5/cmi5-build-common';
import { FramePlacesContext } from '../frame/FramePlaces';
import { watchSlideEnd } from './watchSlideEnd';
import type { ReaderSession } from '../../ReaderSession';

/**
 * Wait this long after a slide change before watching the sentinel. The editor
 * starts out empty, so until the slide's markdown renders the sentinel sits at
 * the top of the page and would read as "scrolled to the bottom".
 */
const SENTINEL_ARM_DELAY_MS = 500;

/**
 * The sentinel must stay visible this long before it counts. Images that load
 * after the text push it back out of view, which cancels the timer.
 */
const SENTINEL_CONFIRM_MS = 750;

/**
 * Credits a slide (that has no activities) once the learner sees its bottom
 * or has stayed on it for the AU's dwell time, whichever comes first.
 * The dwell timer restarts on every visit to the slide.
 *
 * @param sentinelRef element rendered after the slide's last content
 */
export function useSlideEngagement(
  activeTab: number,
  slideData: unknown,
  sentinelRef: RefObject<HTMLElement>,
  auJson: CourseAU,
  onEngage: ReaderSession['engage'],
) {
  const frame = useContext(FramePlacesContext);
  const scroller = frame?.slide ?? null;
  const bar = frame?.slideControls ?? null;

  const dwellSeconds = auJson?.slideDwellSeconds ?? DEFAULT_SLIDE_DWELL_SECONDS;

  useEffect(() => {
    if (!auJson?.slides?.[activeTab]) return;

    let engaged = false;
    let stopWatching: (() => void) | undefined;
    let confirmTimer: ReturnType<typeof setTimeout> | undefined;

    const engage = (eventType: 'scroll_complete' | 'dwell_complete') => {
      if (engaged) return;
      engaged = true;
      cleanup();
      onEngage(activeTab, eventType);
    };

    const dwellTimer = setTimeout(
      () => engage('dwell_complete'),
      dwellSeconds * 1000,
    );

    const armTimer = setTimeout(() => {
      const sentinel = sentinelRef.current;
      if (!sentinel || engaged) return;

      stopWatching = watchSlideEnd(sentinel, scroller, bar, (isInView) => {
        clearTimeout(confirmTimer);
        if (isInView) {
          confirmTimer = setTimeout(
            () => engage('scroll_complete'),
            SENTINEL_CONFIRM_MS,
          );
        }
      });
    }, SENTINEL_ARM_DELAY_MS);

    function cleanup() {
      clearTimeout(dwellTimer);
      clearTimeout(armTimer);
      clearTimeout(confirmTimer);
      stopWatching?.();
    }

    return cleanup;
  }, [
    activeTab,
    slideData,
    auJson,
    dwellSeconds,
    onEngage,
    sentinelRef,
    scroller,
    bar,
  ]);
}
