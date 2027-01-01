import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { useStore } from 'react-redux';
import {
  CourseBuilderState,
  markSlideEdited,
  openSlideMark,
  openSlidePath,
  updateDirtyDisplay,
} from '../../../state/store/courseBuilderReducer';
import { askBeforeUnload } from '../../../services/storage/useAskBeforeUnload';
import { RootState } from '../../../state/store/store';

const dirtyDelay = 1000;

/**
 * Tells whether an edit still waits, for its mark or in its field. It stands
 * outside of the state of the editor, because drawing the whole editor again
 * during an edit can load a block anew, and that removes the steps that Redo
 * needs. The page has one slide editor, and the outline beside it reads this.
 */
class PendingEdit {
  private isPending = false;
  private readonly listeners = new Set<() => void>();

  readonly get = () => this.isPending;

  readonly set = (isPending: boolean) => {
    if (isPending === this.isPending) return;
    this.isPending = isPending;
    this.listeners.forEach((listener) => listener());
  };

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
}

const pendingEdit = new PendingEdit();
const fieldEdit = new PendingEdit();

/** Save can follow the first edit while the course still waits for its mark. */
export const useIsSlideEditPending = () =>
  useSyncExternalStore(pendingEdit.subscribe, pendingEdit.get);

/** Whether an open field has a change that the slide does not hold. */
export const useIsFieldEditPending = () =>
  useSyncExternalStore(fieldEdit.subscribe, fieldEdit.get);

/** Passes on whether a field of the slide editor has such a change. */
export function useNoteFieldEdit(isPending: boolean) {
  useEffect(() => {
    fieldEdit.set(isPending);
    return () => fieldEdit.set(false);
  }, [isPending]);
}

/**
 * Marks the course as unsaved one second after the last edit of a slide, and
 * notes which slide it was, also when the author undoes the edit meanwhile.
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
    slideMark: number;
    slidePath: string | undefined;
  }>();

  const cancel = useCallback(() => {
    clearTimeout(pending.current?.timer);
    pending.current?.stopAsking();
    pending.current = undefined;
    pendingEdit.set(false);
  }, []);

  const flush = useCallback(() => {
    if (!pending.current) return;
    const { courseSource, slideMark, slidePath } = pending.current;
    cancel();
    const state = store.getState();
    // The edit is gone when its course was reloaded or another one was opened.
    if (state.courseBuilder.courseSource !== courseSource) return;
    // A save can move the open slide to another path meanwhile.
    const path =
      openSlideMark(state) === slideMark ? openSlidePath(state) : slidePath;
    if (path) store.dispatch(markSlideEdited(path));
    store.dispatch(updateDirtyDisplay({ reason: 'slide edited' }));
  }, [cancel, store]);

  const schedule = useCallback(() => {
    clearTimeout(pending.current?.timer);
    const state = store.getState();
    pending.current = {
      stopAsking: pending.current?.stopAsking ?? askBeforeUnload(),
      timer: setTimeout(flush, dirtyDelay),
      courseSource: state.courseBuilder.courseSource,
      slideMark: openSlideMark(state),
      slidePath: openSlidePath(state),
    };
    pendingEdit.set(true);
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
