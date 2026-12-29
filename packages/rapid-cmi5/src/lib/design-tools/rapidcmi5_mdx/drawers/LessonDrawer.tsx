import {
  alpha,
  Divider,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  Tooltip,
  Typography,
} from '@mui/material';

import Grid from '@mui/material/Grid2';
import React, { useContext, useMemo, useState } from 'react';
import { AuthorError } from '../../../services/course/authorError';
import { CourseReadLock } from '../editors/CourseReadLock';
import { GitContext } from '../../../state/session/GitContext';

import CourseSelector from '../../course-builder/selectors/CourseSelector';
import LessonTree from './components/LessonTree';
import { ErrorBoundary } from '../editors/ErrorBoundary';
import {
  courseClosedMessage,
  courseDataCache,
  courseHiddenMessage,
  currentAu,
  currentBlock,
} from '../../../state/store/courseBuilderReducer';
import type { RootState } from '../../../state/store/store';
import { useRC5Prompts } from '../../../state/dialogs/useRC5Prompts';
import { RC5Context } from '../../../state/course/RC5Context';

/**
 * Icons
 */
import AddIcon from '@mui/icons-material/Add';
import DeleteForeverIcon from '@mui/icons-material/DeleteForever';
import EditIcon from '@mui/icons-material/Edit';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import IosShareIcon from '@mui/icons-material/IosShare';
import MenuBookIcon from '@mui/icons-material/MenuBook';

import { debugLogError, RowAction, useToaster } from '@rapid-cmi5/ui';
import { listItemProps } from './components/LessonTreeNode';
import { useSelector, useStore } from 'react-redux';
import { Renamer } from './components/Renamer';

import { ButtonOptions } from '@rapid-cmi5/ui';

/** Order important actions */
export enum CourseActionEnum {
  TriggerRename, // this will be hidden to just bring up edit field
  Create,
  Rename,
  Publish,
  Delete,
}

/**
 * Drawer for Visual Designer view
 * Displays course and lesson tree (TODO)
 * @returns
 */
export const LessonDrawer = () => {
  const { availableCourses, currentCourse, currentRepo } =
    useContext(GitContext);

  const courseData = useSelector(courseDataCache);
  const hiddenMessage = useSelector(courseHiddenMessage);
  const isClosed = useSelector(courseClosedMessage) !== undefined;
  const displayToaster = useToaster();
  const currentBlockIndex = useSelector(currentBlock);
  const currentAuIndex = useSelector(currentAu);

  const { changeCourseName, saveSlide } = useContext(RC5Context);
  const store = useStore<RootState>();
  const {
    promptChangeCourse,
    promptCreateCourse,
    promptCreateLesson,
    promptDeleteCourse,
    promptDownloadCourseCMI5Zip,
  } = useRC5Prompts();

  const [menuAnchor, setMenuAnchor] = useState<HTMLElement | null>(null);
  const [menuAnchorPos, setMenuAnchorPos] = useState<number[]>([0, 0]);

  /**
   * context menu for course
   */
  const courseActions = useMemo(
    () => [
      {
        tooltip: 'Rename Course',
        icon: <EditIcon color="inherit" />,
        hidden: true, // hidden for showing the edit field to rename course
        disabled: !currentCourse?.basePath,
      },
      {
        tooltip: 'Create Course',
        icon: <AddIcon color="inherit" />,
        disabled: false,
      },

      {
        tooltip: 'Rename Course',
        icon: <EditIcon color="inherit" />,
        disabled: !currentCourse?.basePath,
      },
      {
        tooltip: 'Publish Course',
        icon: (
          <Stack direction="row">
            <IosShareIcon />
          </Stack>
        ),
        disabled: !currentCourse?.basePath,
      },
      {
        tooltip: 'Delete Course',
        icon: <DeleteForeverIcon color="inherit" />,
        disabled: !currentCourse?.basePath,
      },
    ],
    [currentCourse?.basePath],
  );

  const onCreateCourse = () => {
    if (!saveSlide(true)) return;
    promptCreateCourse();
  };

  /** Tells why nothing can be done with the course while it is not shown. */
  const isCourseShown = () => {
    if (!hiddenMessage) return true;
    displayToaster({
      message: hiddenMessage,
      severity: 'error',
      autoHideDuration: 8000,
    });
    return false;
  };

  const onCreateLesson = () => {
    if (!isCourseShown()) return;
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

  const publishCourse = () => {
    if (!isCourseShown()) return;
    if (!saveSlide(true)) return;
    promptDownloadCourseCMI5Zip();
  };
  const onCourseContextAction = (
    event: React.MouseEvent<HTMLElement>,
    whichAction: number,
  ) => {
    switch (whichAction) {
      case CourseActionEnum.TriggerRename:
        setMenuAnchorPos([event.clientX - 60, event.clientY + 20]);
        break;
      case CourseActionEnum.Create:
        onCreateCourse();
        break;
      case CourseActionEnum.Rename:
        if (!isCourseShown()) return;
        setMenuAnchor(event.currentTarget);
        break;
      case CourseActionEnum.Delete:
        if (currentCourse?.basePath) {
          promptDeleteCourse(currentCourse.basePath, currentCourse.basePath);
        }
        break;
      case CourseActionEnum.Publish:
        publishCourse();
        break;
    }
  };

  const handleCancelNameChange = () => {
    setMenuAnchor(null);
  };

  const updateCourseName = async (newName: string) => {
    try {
      // The rename writes the stored slide, so the typed text is stored first.
      if (!saveSlide()) return;
      await changeCourseName(newName);
    } catch (error) {
      console.error('Failed to rename course', error);
      displayToaster({
        message:
          error instanceof AuthorError
            ? error.message
            : 'Failed to rename course. Please check the course folder.',
        severity: 'error',
        autoHideDuration: 8000,
      });
    }
  };

  return (
    <Stack
      spacing={1}
      sx={{
        backgroundColor: 'background.default',
        height: '100%',
        // The sides leave the actions one line in a window of the usual width.
        padding: '8px 6px',
        overflowY: 'auto',
      }}
    >
      {/* Each group is as wide as its controls, so the second one moves to its
          own line before the two can touch. */}
      <Grid container wrap="wrap" columnSpacing={0.75}>
        <Grid
          size="auto"
          sx={{
            display: 'flex',
            justifyContent: 'flex-start',
            maxWidth: '100%',

            marginTop: '4px',
            marginBottom: 1,
            gap: 1,
          }}
        >
          <CourseSelector
            styleProps={{ minWidth: 0 }}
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
          <Tooltip
            title={
              currentRepo ? 'Create Course' : 'Select a repo to create a course'
            }
          >
            <span>
              <IconButton
                aria-label="create new course"
                id="create-course-button"
                data-testid="create-course-button"
                disabled={!currentRepo}
                onClick={onCreateCourse}
                size="small"
                sx={(theme) => ({
                  backgroundColor: 'primary.main',
                  color: 'primary.contrastText',
                  borderRadius: 6,
                  border: `1px solid ${theme.palette.primary.light}`,
                  minWidth: 32,
                  minHeight: 32,
                  marginTop: '6px',
                  transition:
                    'transform 120ms ease, background-color 120ms ease',
                  '&:hover': {
                    bgcolor: alpha(theme.palette.primary.main, 0.15),
                    transform: 'translateY(-1px)',
                    color: 'primary.main',
                  },
                  '&.Mui-disabled': { opacity: 0.45 },
                })}
              >
                <AddIcon fontSize="inherit" />
              </IconButton>
            </span>
          </Tooltip>
        </Grid>
        {currentCourse?.basePath && (
          <Grid
            size="auto"
            sx={{
              display: 'flex',
              flexGrow: 1,
              flexWrap: 'wrap',
              gap: 0.5,
              justifyContent: 'flex-end',
              marginTop: '6px',
            }}
          >
            <Tooltip title="Create Lesson">
              <span>
                <IconButton
                  aria-label="create new lesson"
                  id="create-lesson"
                  data-testid="create-lesson"
                  disabled={!currentRepo || !currentCourse?.basePath}
                  onClick={onCreateLesson}
                  size="small"
                  sx={(theme) => ({
                    borderRadius: 6,
                    border: `1px solid ${theme.palette.primary.light}`,
                    transition:
                      'transform 120ms ease, background-color 120ms ease',
                    '&:hover': {
                      bgcolor: alpha(theme.palette.primary.main, 0.15),
                      transform: 'translateY(-1px)',
                    },
                    '&.Mui-disabled': { opacity: 0.45 },
                  })}
                >
                  <AddIcon fontSize="small" />
                  <MenuBookIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>

            <Tooltip
              title={
                currentRepo
                  ? 'Publish Course'
                  : 'Publish Not Available. Create a Course.'
              }
            >
              <span>
                <IconButton
                  aria-label="publish course"
                  id="publish-course"
                  data-testid="publish-course"
                  disabled={!currentRepo || !currentCourse?.basePath}
                  onClick={publishCourse}
                  size="small"
                  sx={(theme) => ({
                    borderRadius: 1,
                    border: `1px solid ${theme.palette.primary.light}`,
                    minWidth: 30,
                    transition:
                      'transform 120ms ease, background-color 120ms ease',
                    '&:hover': {
                      bgcolor: alpha(theme.palette.primary.main, 0.15),
                      transform: 'translateY(-1px)',
                    },
                    '&.Mui-disabled': { opacity: 0.45 },
                  })}
                >
                  <IosShareIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>

            <ButtonOptions
              optionButton={(
                handleClick: React.MouseEventHandler<HTMLButtonElement>,
              ) => (
                <Tooltip title="Course Options">
                  <span>
                    <IconButton
                      aria-label="course options"
                      className="nodrag"
                      disabled={!currentRepo}
                      size="small"
                      onClick={handleClick}
                      sx={(theme) => ({
                        borderRadius: 1,
                        border: `1px solid ${theme.palette.primary.light}`,
                        minWidth: 30,
                        '&:hover': {
                          bgcolor: alpha(theme.palette.primary.main, 0.15),
                        },
                        '&.Mui-disabled': { opacity: 0.45 },
                      })}
                    >
                      <MoreVertIcon fontSize="small" />
                    </IconButton>
                  </span>
                </Tooltip>
              )}
              closeOnClick
              onTrigger={(event: React.MouseEvent<HTMLButtonElement>) => {
                onCourseContextAction(event, CourseActionEnum.TriggerRename);
              }}
            >
              <List
                sx={{
                  backgroundColor: (theme) => theme.nav.fill,
                  color: (theme) => theme.nav.icon,
                  display: 'flex',
                  flexDirection: 'column',
                  width: '100%',
                  height: 'auto',
                }}
                component="nav"
              >
                <Typography sx={{ marginLeft: '12px' }} variant="caption">
                  {courseData?.courseTitle || 'No Course Selected'}
                </Typography>

                {courseActions.map((option: RowAction, index: number) => (
                  <React.Fragment key={option.tooltip}>
                    {!option.hidden && (
                      <>
                        {index > 0 && <Divider />}
                        <ListItemButton
                          disabled={option.disabled}
                          sx={{ height: 30 }}
                          onClick={(event) =>
                            onCourseContextAction(event, index)
                          }
                        >
                          <ListItemIcon
                            sx={{
                              p: 0,
                              m: 0,
                              mr: '2px',
                              minWidth: 0,
                            }}
                          >
                            {option.icon}
                          </ListItemIcon>
                          <ListItemText
                            primary={option.tooltip}
                            slotProps={{ primary: listItemProps }}
                          />
                        </ListItemButton>
                      </>
                    )}
                  </React.Fragment>
                ))}
              </List>
            </ButtonOptions>
          </Grid>
        )}
      </Grid>

      {menuAnchor && (
        <Renamer
          anchor={menuAnchor}
          anchorPos={menuAnchorPos}
          element={{
            id: '',
            block: currentBlockIndex,
            lesson: currentAuIndex,
            name: courseData?.courseTitle || '',
            parent: '',
            children: [],
          }}
          onClose={handleCancelNameChange}
          onSave={updateCourseName}
        />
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
              sx={{ color: 'error.main', width: 'auto', marginBottom: '4px' }}
              variant="caption"
            >
              The lessons in this course couldn't be displayed. Select a
              different course above.
            </Typography>
          }
        >
          <CourseReadLock>
            <LessonTree
              courseData={courseData}
              onCreateLesson={onCreateLesson}
            />
          </CourseReadLock>
        </ErrorBoundary>
      ) : (
        <Typography
          sx={{ color: 'text.hint', width: 'auto', marginBottom: '4px' }}
          variant="caption"
        >
          {hiddenMessage ?? 'Please create a course to get started.'}
        </Typography>
      )}
    </Stack>
  );
};
