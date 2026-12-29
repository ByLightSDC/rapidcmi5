import { useContext, useRef } from 'react';
import { useSelector, useStore } from 'react-redux';
import type { CourseData } from '@rapid-cmi5/cmi5-build-common';
import { useToaster } from '@rapid-cmi5/ui';

import { RC5Context } from '../state/course/RC5Context';
import {
  courseRevision,
  currentCourse,
  openSlidePath,
} from '../state/store/courseBuilderReducer';
import type { RootState } from '../state/store/store';
import {
  courseCreatedNotOpenedMessage,
  slideChangedMessage,
} from '../services/course/messages';
import { AuthorError } from '../services/course/authorError';
import { useElectronEvent } from './useElectronEvents';
import {
  createNewCourseFS,
  slugifyPath,
} from '../services/course/useCourseOperationsUtils';
import { getFsInstance } from '../services/storage/gitFsInstance';
import {
  currentRepoAccessObjectSel,
  fsType,
  RepoAccessObject,
} from '../state/store/repoManagerReducer';
import { useCourseOperations } from '../state/session/useCourseOperations';

/**
 * Bridges Electron events into the frontend.
 * Normally the frontend must fireoff commands to electron, this
 * allows for electron to surface events to react.
 * Especially usefull for MCP server.
 */
export const ElectronEventsBridge = () => {
  const {
    saveCourseFile,
    saveMarkdownToCurrentSlide,
    getMarkdownData,
    getUnsavedFieldMessage,
    hasEditorCrashed,
  } = useContext(RC5Context);
  const repoAccessObject = useSelector(currentRepoAccessObjectSel);
  const fsInstance = getFsInstance();
  const store = useStore<RootState>();
  const displayToaster = useToaster();

  // The slide that the assistant has read, as it is identified in the store.
  const slideRead = useRef<string | null>(null);
  const slideNow = () => {
    const state = store.getState();
    return JSON.stringify([
      courseRevision(state),
      currentCourse(state),
      openSlidePath(state),
    ]);
  };

  const sendError = (
    channel: string,
    requestId: string | undefined,
    message: string,
    cause?: unknown,
  ) => {
    if (cause !== undefined) console.error(message, cause);
    if (requestId) {
      window.electronEvents?.send(channel, {
        requestId,
        ok: false,
        error: message,
      });
    }
  };

  const sendNoCourseError = (channel: string, requestId: string) => {
    sendError(
      channel,
      requestId,
      'No course is currently loaded in the editor. Open or create a course before using this tool.',
    );
  };

  const noEditorMessage = () =>
    hasEditorCrashed()
      ? 'The slide editor has crashed. The author has to open Project Files and return to the Visual Designer to start it again.'
      : 'No slide is currently active in the editor.';

  const {
    assertCourseCanBeReplaced,
    assertNoCourseRead,
    loadCourse,
    replaceCourse,
  } = useCourseOperations(fsInstance, null);

  useElectronEvent<{ requestId?: string }>(
    'course:saveCourse',
    async (data) => {
      if (!repoAccessObject) {
        if (data?.requestId)
          sendNoCourseError('course:saveCourse:done', data.requestId);
        return;
      }
      try {
        const changedFiles = await saveCourseFile();
        // Only the author can see and correct the field.
        const fieldMessage = getUnsavedFieldMessage();
        if (fieldMessage) {
          displayToaster({
            message: `Files Saved Locally. ${fieldMessage}`,
            severity: 'warning',
          });
        }
        if (data?.requestId) {
          window.electronEvents?.send('course:saveCourse:done', {
            requestId: data.requestId,
            ok: true,
            changedFiles,
          });
        }
      } catch (error) {
        sendError(
          'course:saveCourse:done',
          data?.requestId,
          error instanceof AuthorError
            ? error.message
            : 'Failed to save course.',
          error,
        );
      }
    },
  );

  useElectronEvent<{ requestId?: string }>(
    'slide:readCurrent',
    async (data) => {
      if (!data?.requestId) return;
      if (!repoAccessObject) {
        sendNoCourseError('slide:readCurrent:done', data.requestId);
        return;
      }

      try {
        const markdown = getMarkdownData();
        if (markdown == null) {
          return sendError(
            'slide:readCurrent:done',
            data.requestId,
            noEditorMessage(),
          );
        }
        slideRead.current = slideNow();
        window.electronEvents?.send('slide:readCurrent:done', {
          requestId: data.requestId,
          ok: true,
          markdown,
        });
      } catch (error) {
        sendError(
          'slide:readCurrent:done',
          data?.requestId,
          'Failed to read the current slide.',
          error,
        );
      }
    },
  );

  useElectronEvent<{ requestId?: string; markdown?: string }>(
    'slide:updateCurrent',
    async (data) => {
      if (!data?.requestId) return;
      if (!repoAccessObject) {
        sendNoCourseError('slide:updateCurrent:done', data.requestId);
        return;
      }

      try {
        if (typeof data.markdown !== 'string') {
          return sendError(
            'slide:updateCurrent:done',
            data.requestId,
            'slide:updateCurrent requires markdown.',
          );
        }
        if (getMarkdownData() == null) {
          return sendError(
            'slide:updateCurrent:done',
            data.requestId,
            noEditorMessage(),
          );
        }

        // An answer to an older text would replace what is there now.
        if (slideRead.current !== null && slideRead.current !== slideNow()) {
          throw new AuthorError(slideChangedMessage);
        }

        const saved = saveMarkdownToCurrentSlide(data.markdown);
        if (!saved) {
          return sendError(
            'slide:updateCurrent:done',
            data.requestId,
            'The editor rejected the markdown.',
          );
        }

        window.electronEvents?.send('slide:updateCurrent:done', {
          requestId: data.requestId,
          ok: true,
        });
      } catch (error) {
        sendError(
          'slide:updateCurrent:done',
          data?.requestId,
          error instanceof AuthorError
            ? error.message
            : 'Failed to update the current slide.',
          error,
        );
      }
    },
  );

  useElectronEvent<{
    requestId?: string;
    course: CourseData;
    repoName: string;
  }>('course:createCourse', async (data) => {
    const r: RepoAccessObject = {
      fileSystemType: fsType.localFileSystem,
      repoName: data.repoName,
    };
    try {
      assertNoCourseRead();
      assertCourseCanBeReplaced();
      // The new course would close the field, and its text would go with it.
      const fieldMessage = getUnsavedFieldMessage();
      if (fieldMessage) throw new AuthorError(fieldMessage);
      const courseId = await replaceCourse(async () => {
        const createdId = await createNewCourseFS({
          course: data.course,
          fsInstance,
          r,
        });
        const basePath = slugifyPath(data.course.courseTitle);
        const { status } = await loadCourse(basePath, r).catch(
          (error: unknown) => {
            console.error('Failed to open the new course.', error);
            return { status: 'unreadable' };
          },
        );
        if (status !== 'read') {
          throw new AuthorError(courseCreatedNotOpenedMessage);
        }
        return createdId;
      });

      if (data?.requestId) {
        window.electronEvents?.send('course:createCourse:done', {
          requestId: data.requestId,
          ok: true,
          courseId,
        });
      }
    } catch (error) {
      sendError(
        'course:createCourse:done',
        data?.requestId,
        error instanceof AuthorError
          ? error.message
          : 'Failed to create course.',
        error,
      );
    }
  });

  return null;
};
