import { useCallback, useEffect, useRef } from 'react';
import { useStore } from 'react-redux';
import {
  CourseBuilderState,
  updateDirtyDisplay,
} from '../../../state/store/courseBuilderReducer';
import { askBeforeUnload } from '../../../services/storage/useAskBeforeUnload';
import { RootState } from '../../../state/store/store';

const dirtyDelay = 1000;

/**
 * Marks the course as unsaved one second after the last edit of a slide.
 * Leaving the editor marks it at once, so that a late edit is not forgotten.
 * @returns schedule, to call on every edit, flush, which marks a waiting edit
 * now, and cancel, which forgets it together with a slide that is deleted. A
 * save has to flush first, or the mark would follow the save.
 */
export function useDebouncedDirtyFlag() {
  const store = useStore<RootState>();
  const pending = useRef<{
    stopAsking: () => void;
    timer: ReturnType<typeof setTimeout>;
    courseSource: CourseBuilderState['courseSource'];
  }>();

  const cancel = useCallback(() => {
    clearTimeout(pending.current?.timer);
    pending.current?.stopAsking();
    pending.current = undefined;
  }, []);

  const flush = useCallback(() => {
    if (!pending.current) return;
    const { courseSource } = pending.current;
    cancel();
    // The edit is gone when its course was reloaded or another one was opened.
    if (store.getState().courseBuilder.courseSource !== courseSource) return;
    store.dispatch(updateDirtyDisplay({ reason: 'slide edited' }));
  }, [cancel, store]);

  const schedule = useCallback(() => {
    clearTimeout(pending.current?.timer);
    pending.current = {
      stopAsking: pending.current?.stopAsking ?? askBeforeUnload(),
      timer: setTimeout(flush, dirtyDelay),
      courseSource: store.getState().courseBuilder.courseSource,
    };
  }, [flush, store]);

  useEffect(() => flush, [flush]);
  useEffect(
    () =>
      store.subscribe(() => {
        if (
          pending.current &&
          pending.current.courseSource !==
            store.getState().courseBuilder.courseSource
        )
          cancel();
      }),
    [cancel, store],
  );

  return { schedule, flush, cancel };
}
