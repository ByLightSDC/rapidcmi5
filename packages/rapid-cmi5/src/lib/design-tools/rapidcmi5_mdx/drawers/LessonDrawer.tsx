import { Button, Typography } from '@mui/material';
import { createPortal } from 'react-dom';
import { useContext, useId, useState } from 'react';
import {
  BookOpen,
  Ellipsis,
  FilePlus,
  FolderPlus,
  Pencil,
  Plus,
  Trash2,
  Undo2,
  Upload,
} from 'lucide-react';
import {
  ActionMenu,
  ToolButton,
  ToolbarButton,
  debugLogError,
} from '@rapid-cmi5/ui';
import { useSelector, useStore } from 'react-redux';
import { useLeaveStep } from '../../../app/leaveStep';
import { ViewModeEnum } from '../../../state/dialogs/CourseBuilderTypes';
import { OutlineActionsContext } from '../../../app/shellLayout';
import { useAddSlide } from '../../../state/course/useAddSlide';
import { CourseRenamer } from './components/CourseRenamer';
import { CourseReadLock } from '../editors/CourseReadLock';
import { GitContext } from '../../../state/session/GitContext';

import CourseSelector from '../../course-builder/selectors/CourseSelector';
import LessonTree, { type LessonExpansion } from './components/LessonTree';
import { ErrorBoundary } from '../editors/ErrorBoundary';
import {
  courseClosedMessage,
  courseDataCache,
  currentAu,
  currentBlock,
  currentSlideNum,
  isCourseLoading,
  hasUnfinishedSave,
  isSavingCourse,
  openSlide,
} from '../../../state/store/courseBuilderReducer';
import type { RootState } from '../../../state/store/store';
import { useRC5Prompts } from '../../../state/dialogs/useRC5Prompts';
import { usePublishCourse } from '../../../state/course/usePublishCourse';
import { RC5Context } from '../../../state/course/RC5Context';

export const LessonDrawer = ({
  expansion,
}: {
  expansion?: LessonExpansion;
}) => {
  const { availableCourses, currentCourse, currentRepo } =
    useContext(GitContext);

  const courseData = useSelector(courseDataCache);
  const { hiddenMessage, canPublish, publishCourse, isCourseShown } =
    usePublishCourse();
  const leave = useLeaveStep();
  const lessonHintId = useId();
  const lessonHint =
    !currentCourse?.basePath || hiddenMessage
      ? 'Open a course first'
      : undefined;
  const isClosed = useSelector(courseClosedMessage) !== undefined;
  const currentBlockIndex = useSelector(currentBlock);
  const currentAuIndex = useSelector(currentAu);

  const { saveSlide } = useContext(RC5Context);
  const store = useStore<RootState>();
  const {
    promptChangeCourse,
    promptCreateCourse,
    promptCreateLesson,
    promptDeleteCourse,
    promptDiscardCourse,
  } = useRC5Prompts();

  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [newAnchor, setNewAnchor] = useState<HTMLElement | null>(null);
  const [courseAnchor, setCourseAnchor] = useState<HTMLElement | null>(null);
  const header = useContext(OutlineActionsContext);
  const addSlide = useAddSlide();
  const unfinished = useSelector(hasUnfinishedSave);
  const saving = useSelector(isSavingCourse);
  const loading = useSelector(isCourseLoading);
  const slide = useSelector(openSlide);
  const index = useSelector(currentSlideNum);
  const canInsertSlide = Boolean(
    currentCourse?.basePath &&
      !hiddenMessage &&
      courseData.blocks[currentBlockIndex]?.aus[currentAuIndex]?.dirPath &&
      slide,
  );

  const insertSlide = async () => {
    if (loading || !currentRepo || !canInsertSlide || !saveSlide()) return;
    await addSlide({
      blockIndex: currentBlockIndex,
      auIndex: currentAuIndex,
      insertionPoint: index + 1,
    });
  };

  const onCreateCourse = () => {
    if (!saveSlide(true)) return;
    promptCreateCourse();
  };

  const onCreateLesson = () => {
    if (hiddenMessage || !currentCourse?.basePath) return;
    if (!saveSlide()) return;
    // The project can already have another course selected than the open one.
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

  const handleCancelNameChange = () => {
    setMenuAnchor(null);
  };

  const newButton = (
    <ToolbarButton
      label="New"
      Icon={Plus}
      size="small"
      variant="tinted"
      aria-haspopup="menu"
      aria-expanded={Boolean(newAnchor)}
      disabled={!currentRepo}
      data-testid="create-course-button"
      onClick={(event) => setNewAnchor(event.currentTarget)}
    />
  );
  return (
    <div className="course-outline">
      {header ? createPortal(newButton, header) : newButton}
      {newAnchor && (
        <ActionMenu
          label="New"
          anchorEl={newAnchor}
          onClose={() => setNewAnchor(null)}
          groups={[
            {
              items: [
                {
                  id: 'slide',
                  label: 'Slide after current',
                  Icon: FilePlus,
                  disabledReason: loading
                    ? 'The course is loading'
                    : !canInsertSlide
                      ? 'Open a slide first'
                      : undefined,
                  onSelect: insertSlide,
                },
                {
                  id: 'lesson',
                  label: 'Lesson',
                  Icon: FolderPlus,
                  disabledReason: lessonHint,
                  onSelect: onCreateLesson,
                },
                {
                  id: 'course',
                  label: 'Course',
                  Icon: BookOpen,
                  onSelect: onCreateCourse,
                },
              ],
            },
          ]}
        />
      )}
      <div className="outline-course">
        <CourseSelector
          // The list ignores a choice of the course that it already shows, and
          // the author has to be able to choose a closed course again.
          currentCoursePath={isClosed ? undefined : currentCourse?.basePath}
          currentRepo={currentRepo || undefined}
          availableCourses={availableCourses}
          disabled={!availableCourses || availableCourses?.length === 0}
          onSelect={(coursePath: string) => {
            if (!saveSlide(true)) return;
            promptChangeCourse(coursePath);
          }}
        />

        {currentCourse?.basePath && (
          <ToolButton
            Icon={Ellipsis}
            label="course options"
            aria-haspopup="menu"
            aria-expanded={Boolean(courseAnchor)}
            onClick={(event) => setCourseAnchor(event.currentTarget)}
          />
        )}
        {courseAnchor && (
          <ActionMenu
            label="Course options"
            anchorEl={courseAnchor}
            onClose={() => setCourseAnchor(null)}
            groups={[
              {
                label: courseData?.courseTitle,
                items: [
                  {
                    id: 'create',
                    label: 'Create Course',
                    Icon: Plus,
                    onSelect: onCreateCourse,
                  },
                  {
                    id: 'rename',
                    label: 'Rename Course',
                    Icon: Pencil,
                    onSelect: () => {
                      if (isCourseShown())
                        setMenuAnchor(
                          courseAnchor
                            .closest('.outline-course')
                            ?.querySelector('input') ?? courseAnchor,
                        );
                    },
                  },
                  {
                    id: 'publish',
                    label: 'Export',
                    Icon: Upload,
                    onSelect: publishCourse,
                    disabledReason: canPublish
                      ? undefined
                      : 'Open a course first',
                  },
                  {
                    id: 'discard',
                    label: 'Discard unsaved changes',
                    Icon: Undo2,
                    disabledReason: saving
                      ? 'Wait for the save to finish'
                      : unfinished
                        ? 'Finish saving before discarding changes'
                        : undefined,
                    onSelect: promptDiscardCourse,
                  },
                  {
                    id: 'delete',
                    label: 'Delete Course',
                    disabledReason: availableCourses.some(
                      (course) => course.basePath !== currentCourse?.basePath,
                    )
                      ? undefined
                      : 'A project needs one course',
                    Icon: Trash2,
                    danger: true,
                    onSelect: () => {
                      if (currentCourse?.basePath)
                        promptDeleteCourse(
                          currentCourse.basePath,
                          currentCourse.basePath,
                        );
                    },
                  },
                ],
              },
            ]}
          />
        )}
      </div>
      {menuAnchor && (
        <CourseRenamer anchor={menuAnchor} onClose={handleCancelNameChange} />
      )}
      {currentCourse && courseData?.courseTitle && !hiddenMessage ? (
        // A course the tree can't render must not take down the whole app,
        // since the first course is auto-loaded on every launch. Keep the
        // course selector above usable so the user can pick another course.
        <ErrorBoundary
          resetKey={courseData.courseId}
          fallback={
            <Typography
              data-testid="lesson-tree-error"
              color="error"
              variant="caption"
            >
              The lessons in this course couldn't be displayed. Select a
              different course above.
            </Typography>
          }
        >
          <CourseReadLock>
            <LessonTree
              key={courseData.courseId}
              expansion={expansion}
              courseData={courseData}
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
      {currentCourse?.basePath && (
        <div className="outline-footer">
          <ToolbarButton
            Icon={Plus}
            label="create new lesson"
            hint={lessonHint ?? 'Create Lesson'}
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
        </div>
      )}
    </div>
  );
};
