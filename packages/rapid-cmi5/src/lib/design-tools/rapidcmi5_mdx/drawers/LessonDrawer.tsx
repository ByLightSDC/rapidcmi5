import { Button, Typography } from '@mui/material';
import { useLeaveStep } from '../../../app/leaveStep';
import { ViewModeEnum } from '../../../state/dialogs/CourseBuilderTypes';
import { useContext, useId } from 'react';
import { Plus } from 'lucide-react';
import { ToolbarButton, debugLogError } from '@rapid-cmi5/ui';
import { useSelector, useStore } from 'react-redux';
import { CourseReadLock } from '../editors/CourseReadLock';
import { GitContext } from '../../../state/session/GitContext';

import LessonTree, {
  type LessonExpansion,
  type SuggestedRows,
} from './components/LessonTree';
import { SavedLine } from './components/SavedLine';
import { ErrorBoundary } from '../editors/ErrorBoundary';
import {
  courseClosedMessage,
  courseDataCache,
  currentBlock,
  isCourseLoading,
} from '../../../state/store/courseBuilderReducer';
import type { RootState } from '../../../state/store/store';
import { useRC5Prompts } from '../../../state/dialogs/useRC5Prompts';
import { usePublishCourse } from '../../../state/course/usePublishCourse';
import { RC5Context } from '../../../state/course/RC5Context';

export const LessonDrawer = ({
  expansion,
  suggested,
}: {
  suggested?: SuggestedRows;
  expansion?: LessonExpansion;
}) => {
  const { currentCourse, currentRepo } = useContext(GitContext);
  const courseData = useSelector(courseDataCache);
  const { hiddenMessage } = usePublishCourse();
  const leave = useLeaveStep();
  const lessonHintId = useId();
  const lessonHint =
    !currentCourse?.basePath || hiddenMessage
      ? 'Open a course first'
      : undefined;
  const isClosed = useSelector(courseClosedMessage) !== undefined;
  const currentBlockIndex = useSelector(currentBlock);
  const { saveSlide } = useContext(RC5Context);
  const store = useStore<RootState>();
  const { promptCreateLesson, promptCreateCourse } = useRC5Prompts();
  const loading = useSelector(isCourseLoading);
  const openCoursePath = useSelector(
    (state: RootState) => state.courseBuilder.courseSource?.basePath,
  );
  const shown =
    currentCourse?.basePath && courseData?.courseTitle && !hiddenMessage;
  const empty =
    shown &&
    Array.isArray(courseData.blocks) &&
    courseData.blocks.length > 0 &&
    courseData.blocks.every((block) => block?.aus?.length === 0);
  // The project can already have another course selected than the open one.
  const isOpenCourse = shown && openCoursePath === currentCourse.basePath;
  const onCreateCourse = () => {
    if (!saveSlide(true)) return;
    promptCreateCourse();
  };

  const onCreateLesson = () => {
    if (hiddenMessage || !currentCourse?.basePath) return;
    if (!saveSlide()) return;
    const { courseSource } = store.getState().courseBuilder;
    if (!courseSource) {
      debugLogError('No course is open');
      return;
    }
    if (
      !courseData ||
      !courseData.blocks ||
      !courseData.blocks[currentBlockIndex]
    ) {
      debugLogError('Course data not available');
      return;
    }
    promptCreateLesson(courseData.courseTitle, courseSource, currentBlockIndex);
  };

  return (
    <div className="course-outline" data-testid="course-outline">
      {empty ? (
        <Typography color="text.secondary" align="center" sx={{ mt: 'auto' }}>
          No lessons yet
        </Typography>
      ) : shown ? (
        <ErrorBoundary
          resetKey={courseData.courseId}
          fallback={
            <Typography
              data-testid="lesson-tree-error"
              color="error"
              variant="caption"
            >
              The lessons in this course couldn't be displayed. Select a
              different course from the menu at the top.
            </Typography>
          }
        >
          <CourseReadLock>
            <LessonTree
              key={courseData.courseId}
              expansion={expansion}
              courseData={courseData}
              suggested={suggested}
            />
          </CourseReadLock>
        </ErrorBoundary>
      ) : isClosed ? (
        <Button onClick={() => leave(ViewModeEnum.CodeEditor)}>
          Open Project Files
        </Button>
      ) : (
        <Typography color="text.secondary" variant="caption">
          {hiddenMessage ?? 'Please create a course to get started.'}
        </Typography>
      )}
      {!currentCourse && !hiddenMessage && (
        <ToolbarButton
          Icon={Plus}
          label="New course"
          disabled={!currentRepo || loading}
          onClick={onCreateCourse}
        >
          New course
        </ToolbarButton>
      )}
      {currentCourse?.basePath && (
        <div className={empty ? 'outline-empty' : 'outline-footer'}>
          <ToolbarButton
            Icon={Plus}
            label="create new lesson"
            hint={lessonHint ?? 'Add lesson'}
            aria-describedby={lessonHint ? lessonHintId : undefined}
            variant="outlined"
            fullWidth
            disabled={!currentRepo || Boolean(hiddenMessage)}
            data-testid="create-lesson"
            onClick={onCreateLesson}
          >
            Add lesson
          </ToolbarButton>
          {lessonHint && (
            <Typography
              id={lessonHintId}
              variant="caption"
              color="text.secondary"
            >
              {lessonHint}
            </Typography>
          )}
          {isOpenCourse && <SavedLine />}
        </div>
      )}
    </div>
  );
};
