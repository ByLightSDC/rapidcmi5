import { useFileStep } from './leaveStep';
import { useContext } from 'react';
import { useSelector } from 'react-redux';
import { CourseRenamer } from '../design-tools/rapidcmi5_mdx/drawers/components/CourseRenamer';
import { useIsFieldEditPending } from '../design-tools/rapidcmi5_mdx/editors/useDebouncedDirtyFlag';
import { useHasChangesToSave } from '../design-tools/rapidcmi5_mdx/editors/useHasChangesToSave';
import { RC5Context } from '../state/course/RC5Context';
import { useRC5Prompts } from '../state/dialogs/useRC5Prompts';
import { GitContext } from '../state/session/GitContext';
import {
  courseClosedMessage,
  hasUnfinishedSave,
  isSavingCourse,
  courseHiddenMessage,
  isCourseLoading,
} from '../state/store/courseBuilderReducer';
import type { RootState } from '../state/store/store';

export function useCourseMenu() {
  const { availableCourses, currentCourse } = useContext(GitContext);
  const { saveSlide } = useContext(RC5Context);
  const askFile = useFileStep();
  const {
    promptChangeCourse,
    promptCreateCourse,
    promptDeleteCourse,
    promptDiscardCourse,
  } = useRC5Prompts();
  const closed = useSelector(courseClosedMessage);
  const hidden = useSelector(courseHiddenMessage);
  const loading = useSelector(isCourseLoading);
  const saving = useSelector(isSavingCourse);
  const hasChanges = useHasChangesToSave();
  const hasFieldEdit = useIsFieldEditPending();
  const unfinished = useSelector(hasUnfinishedSave);
  const source = useSelector(
    (state: RootState) => state.courseBuilder.courseSource,
  );
  const title = useSelector(
    (state: RootState) => state.courseBuilder.courseData.courseTitle,
  );
  const path = currentCourse?.basePath;
  const selected = availableCourses.find((course) => course.basePath === path);
  const retry = closed ? (path ?? availableCourses[0]?.basePath) : undefined;
  const open = !closed && path && source?.basePath === path ? path : undefined;
  // A course keeps its name while it is renamed and read again.
  const shown = open ?? (loading ? selected?.basePath : undefined);
  return {
    courses: availableCourses,
    askFile,
    discard: promptDiscardCourse,
    discardReason: saving
      ? 'Wait for the save to finish'
      : unfinished
        ? 'Finish saving before discarding changes'
        : hasChanges || hasFieldEdit
          ? undefined
          : 'There are no unsaved changes',
    path: shown,
    title: shown ? (open && title) || selected?.courseTitle || shown : retry,
    retry,
    reason: loading ? 'The course is loading' : closed ? undefined : hidden,
    select: (next: string) => {
      if (next !== open && saveSlide(true)) promptChangeCourse(next);
    },
    create: () => {
      if (saveSlide(true)) promptCreateCourse();
    },
    remove: () => {
      const target = open ?? retry;
      if (target) promptDeleteCourse(target, target);
    },
    rename: (anchor: HTMLElement, onClose: () => void) => (
      <CourseRenamer anchor={anchor} onClose={onClose} />
    ),
  };
}
