import { useContext } from 'react';
import { useSelector, useStore } from 'react-redux';

import { RC5Context } from '../state/course/RC5Context';
import { AuthorError } from '../services/course/authorError';
import type { RootState } from '../state/store/store';
import { editorCrashedMessage } from '../services/course/messages';
import { useElectronEvent } from '../hooks/useElectronEvents';
import { useHostOptions } from './HostOptionsContext';
import { outlineOf, slideAt } from './openCourse';
import { useSuggestedEdit } from './useSuggestedEdit';
import { currentRepoAccessObjectSel } from '../state/store/repoManagerReducer';

/**
 * Bridges Electron events into the frontend.
 * Normally the frontend must fireoff commands to electron, this
 * allows for electron to surface events to react.
 * Especially usefull for MCP server. No event changes a slide or a file: an
 * edit of the assistant only opens a card, and the author applies it there.
 */
export const ElectronEventsBridge = () => {
  const { hasEditorCrashed } = useContext(RC5Context);
  const { onSuggestedEditChange } = useHostOptions();
  const { read, readSlide, revisionOf, suggest } = useSuggestedEdit(
    onSuggestedEditChange,
  );
  const store = useStore<RootState>();
  const repoAccessObject = useSelector(currentRepoAccessObjectSel);

  /** Answers a request about the open slide, or says why that is not possible. */
  const answer = async (
    channel: string,
    requestId: string | undefined,
    work: () => Promise<object | undefined>,
    failure: string,
  ) => {
    if (!requestId) return;
    const send = (reply: object) =>
      window.electronEvents?.send(`${channel}:done`, { requestId, ...reply });
    if (!repoAccessObject) {
      send({
        ok: false,
        error:
          'No course is currently loaded in the editor. The author has to open a course first.',
      });
      return;
    }
    try {
      const result = await work();
      const noEditor = hasEditorCrashed()
        ? editorCrashedMessage
        : 'No slide is currently active in the editor.';
      send(result ? { ok: true, ...result } : { ok: false, error: noEditor });
    } catch (error) {
      console.error(failure, error);
      send({
        ok: false,
        error: error instanceof AuthorError ? error.message : failure,
      });
    }
  };

  useElectronEvent<{ requestId?: string }>('slide:readCurrent', (data) =>
    answer(
      'slide:readCurrent',
      data?.requestId,
      async () => {
        const slide = await read();
        const project = repoAccessObject?.repoName ?? '';
        return slide && { ...slide, target: { project, ...slide.target } };
      },
      'Failed to read the current slide.',
    ),
  );

  useElectronEvent<{
    requestId?: string;
    markdown?: string;
    expectedRevision?: string;
  }>('slide:suggest', (data) =>
    answer(
      'slide:suggest',
      data?.requestId,
      () => suggest(data.markdown ?? '', data.expectedRevision),
      'Failed to suggest an edit of the current slide.',
    ),
  );

  // Both take what the author typed first, so that nothing unsaved is missing.
  useElectronEvent<{ requestId?: string }>('course:outline', (data) =>
    answer(
      'course:outline',
      data?.requestId,
      async () => {
        const text = await readSlide();
        const { courseBuilder } = store.getState();
        const { open, ...outline } = outlineOf(courseBuilder);
        const isShown = text !== undefined || hasEditorCrashed();
        if (!open || !isShown) return outline;
        return { ...outline, open: { ...open, revision: revisionOf(text) } };
      },
      'Failed to read the outline of the course.',
    ),
  );

  useElectronEvent<{ requestId?: string; place?: string }>(
    'slide:read',
    (data) =>
      answer(
        'slide:read',
        data?.requestId,
        async () => {
          const text = await readSlide();
          const { courseBuilder } = store.getState();
          return slideAt(courseBuilder, data.place ?? '', text);
        },
        'Failed to read the slide.',
      ),
  );

  return null;
};
