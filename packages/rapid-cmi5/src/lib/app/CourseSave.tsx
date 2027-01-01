import { Alert, Stack } from '@mui/material';
import { ModalDialog, modal, setModal, useToaster } from '@rapid-cmi5/ui';
import { useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';

import { isSaveLineInView } from './SaveState';
import { storeDecisions } from '../features/changes/PullReview';
import {
  OpenReviewError,
  SaveCanceledError,
  SavedCourseHiddenError,
} from '../services/course/authorError';
import { PartialSaveError } from '../services/course/partialSaveError';
import {
  endPullToSaveMessage,
  slidesLeftOutMessage,
} from '../services/course/messages';
import {
  errorMessage,
  SlideChangedError,
  StagingNotConfirmedError,
} from '../services/git/gitErrors';
import { canEndReview } from '../services/git/pullReview';
import { getFsInstance } from '../services/storage/gitFsInstance';
import { hasUnsavedEdits } from '../services/storage/unsavedText';
import { RC5Context } from '../state/course/RC5Context';
import { MessageType, ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import {
  discardCourseModalId,
  saveCourseFileBeforeModalId,
  saveCourseFileModalId,
} from '../state/dialogs/constants';
import { GitContext } from '../state/session/GitContext';
import {
  announceSaveInOutline,
  filesLeftToStage,
  hasPendingStage,
  setLastSaveFailed,
  hasRefusedSave,
  hasUnfinishedSave,
  isDisplayDirty,
  isFirstSaveNeeded,
  isSavingCourse,
  lastSaveFailed,
  setFilesLeftToStage,
  setSavingCourse,
  updateDirtyDisplay,
} from '../state/store/courseBuilderReducer';
import {
  currentRepoAccessObjectSel,
  fsType,
} from '../state/store/repoManagerReducer';
import type { RootState } from '../state/store/store';

const incomplete =
  'The last save did not finish. Do not reload the page or discard changes until a save succeeds.';
const refused =
  'Your changes may only be in this tab. Do not reload the page until a save succeeds.';
const endPullLabel = 'End the pull';
const titles = {
  failed: "Couldn't save the course",
  partial: 'The course was only partly saved',
  stepLeft: 'The course is saved, but one step is left',
  changesLeft: 'Some changes are not saved yet',
};

export function CourseSave() {
  const request = useSelector(modal);
  const { type, meta } = request;
  const discard = type === discardCourseModalId;
  const active =
    discard ||
    type === saveCourseFileModalId ||
    type === saveCourseFileBeforeModalId;
  const leaving =
    meta?.notify === MessageType.changeCourse ||
    meta?.notify === MessageType.createCourse ||
    (meta?.notify === MessageType.navigate &&
      meta.meta?.destination === ViewModeEnum.RepoSelector);
  const store = useStore<RootState>();
  const dispatch = useDispatch();
  const dismissNotice = useRef<() => void>();
  const notify = useToaster(dismissNotice);
  const {
    pendingLesson: suggestion,
    saveSlide,
    saveCourseFile,
    getUnsavedFieldMessage,
    getUnsavedPartMessage,
    getKeptSlideMessage,
    discardLessonChanges,
    sendMessage,
  } = useContext(RC5Context);
  const {
    handleEndReview,
    handleStageAll,
    isRepoConnectedToRemote,
    gitRepoCommits,
    pullReview,
    storageEnd,
  } = useContext(GitContext);
  const pendingLesson = meta?.courseRequest ? undefined : suggestion;
  const saving = useSelector(isSavingCourse);
  const blocked = useSelector(hasUnfinishedSave);
  const failed = useSelector(hasRefusedSave);
  const title = useSelector(
    (state: RootState) => state.courseBuilder.courseData.courseTitle,
  );
  const source = useSelector(
    (state: RootState) => state.courseBuilder.courseSource,
  );
  // Another dialog can replace the save request while a write is in flight.
  // Keep the result for this course until the author closes it or retries.
  const [issue, setIssue] = useState<{
    source: typeof source;
    message: string;
    title: string;
    canEndPull: boolean;
  }>();
  const problem = issue?.source === source ? issue.message : '';
  const canEndPull = !!problem && !!issue?.canEndPull;
  const setProblem = useCallback(
    (message: string, title = titles.failed, canEndPull = false) => {
      setIssue({ source, message, title, canEndPull });
    },
    [source],
  );
  const [canClose, setCanClose] = useState(false);
  const started = useRef<typeof request>();

  const close = useCallback(() => {
    setIssue(undefined);
    if (modal(store.getState()) === request && request.type)
      dispatch(setModal({ type: '', id: null, name: null }));
  }, [dispatch, request, store]);

  const finish = useCallback(
    (saved: boolean, leftFields?: string) => {
      if (modal(store.getState()) !== request) return;
      close();
      if (!meta?.notify || meta.notify === MessageType.remountLesson) return;
      const slide = meta.slide;
      sendMessage({
        type: meta.notify,
        meta: {
          ...meta,
          leftFields,
          slide: saved && slide ? { ...slide, shownText: undefined } : slide,
        },
      });
    },
    [close, meta, request, sendMessage, store],
  );

  const drop = async () => {
    if (isSavingCourse(store.getState()) || hasUnfinishedSave(store.getState()))
      return;
    const field = getUnsavedFieldMessage();
    if (
      leaving &&
      (storageEnd === 'lost' || !isDisplayDirty(store.getState())) &&
      field
    )
      return finish(false, field);
    dispatch(setSavingCourse(true));
    try {
      await discardLessonChanges(canClose);
      dispatch(updateDirtyDisplay({ counter: 0 }));
      finish(false);
    } catch (error) {
      setCanClose(error instanceof SavedCourseHiddenError);
      setProblem(errorMessage(error, 'Unable to discard the changes.'));
    } finally {
      dispatch(setSavingCourse(false));
    }
  };

  const save = useCallback(async () => {
    if (isSavingCourse(store.getState())) return;
    dismissNotice.current?.();
    dismissNotice.current = undefined;
    if ((!meta?.captured || problem) && !saveSlide(true)) return;
    const state = store.getState();
    const current = () =>
      source === store.getState().courseBuilder.courseSource;
    const repo = currentRepoAccessObjectSel(state);
    const write =
      isDisplayDirty(state) || (!meta?.notify && isFirstSaveNeeded(state));
    const stage = hasPendingStage(state) || lastSaveFailed(state);
    const part = getUnsavedPartMessage();
    // The save clears the list of changed slides that this message needs.
    const kept = getKeptSlideMessage();
    // Text typed during a write belongs to the next save. Only a field that
    // still refuses its text after the flush needs the author to intervene.
    const field = () => getUnsavedFieldMessage(true);
    // An edit may still be waiting for its delayed dirty mark.
    const hasNewerEdits = () =>
      hasUnsavedEdits() || isDisplayDirty(store.getState());
    const leftUnsaved = () =>
      [part, field(), hasNewerEdits() && 'Newer changes are still unsaved.']
        .filter(Boolean)
        .join(' ');
    if (!write && !stage) {
      const warning = [part, field()].filter(Boolean).join(' ');
      if (warning) setProblem(warning, titles.changesLeft);
      else finish(false);
      return;
    }
    dispatch(setSavingCourse(true));
    let written = false;
    let files = filesLeftToStage(state) ?? [];
    try {
      const fs = getFsInstance();
      const browser =
        !fs.isElectron && repo?.fileSystemType === fsType.inBrowser;
      if (browser) await fs.runningSaves;
      if (!current()) return;
      const changed = write ? await saveCourseFile() : [];
      if (!current()) return;
      written = true;
      files = [...new Set([...files, ...changed])];
      if (browser && fs.runningGitWork)
        throw new Error(
          'Other project work is still running. Try again when it finishes.',
        );
      const skipped = await handleStageAll(false, files, true, (paths) => {
        files = paths;
      });
      if (!current()) return;
      dispatch(setFilesLeftToStage({ files: [] }));
      dispatch(setLastSaveFailed(false));
      const leftOut = skipped?.length && slidesLeftOutMessage(skipped);
      if (leftOut || part || field()) {
        const unsaved = leftUnsaved();
        setProblem(
          ['Your files are saved.', leftOut, unsaved].filter(Boolean).join(' '),
          unsaved ? titles.changesLeft : titles.stepLeft,
        );
        return;
      }
      if (hasNewerEdits()) {
        if (meta?.notify && meta.notify !== MessageType.remountLesson) {
          setProblem(
            'Newer changes are still unsaved. Save again to continue.',
            titles.changesLeft,
          );
          return;
        }
        notify({
          message: 'Newer changes are still unsaved.',
          severity: 'info',
        });
      } else if (kept)
        notify({ message: `Saved. ${kept}`, severity: 'warning' });
      else if (
        (!meta?.notify || meta.notify === MessageType.remountLesson) &&
        isSaveLineInView()
      )
        dispatch(announceSaveInOutline());
      else notify({ message: 'Saved', severity: 'success' });
      finish(true);
    } catch (error) {
      if (!current()) return;
      if (error instanceof SaveCanceledError) return close();
      dispatch(setLastSaveFailed(true));
      if (error instanceof OpenReviewError && canEndReview(pullReview))
        return setProblem(endPullToSaveMessage, titles.failed, true);
      const reason = errorMessage(
        error,
        'The operation could not be completed.',
      );
      if (!written) {
        const failure = error instanceof PartialSaveError ? error : undefined;
        const slide = failure?.failedSlide;
        const partial =
          failure &&
          !failure.progress.isRefused &&
          failure.progress.steps.some(
            (step) => step.type !== 'write' || step.content !== undefined,
          );
        const subject = slide ? ` for “${slide.title}”` : '';
        const path =
          slide && !reason.includes(slide.path) ? ` (${slide.path})` : '';
        setProblem(
          `Couldn't confirm the save${subject}${path}. ${reason}`,
          partial ? titles.partial : titles.failed,
        );
        return;
      }
      const changed = error instanceof SlideChangedError;
      dispatch(setFilesLeftToStage({ files, leaveOutMatched: changed }));
      const plain = !isRepoConnectedToRemote && !gitRepoCommits?.length;
      const detail = plain
        ? 'Your files are saved. The change list could not be updated.'
        : error instanceof StagingNotConfirmedError
          ? 'Your files are saved.'
          : 'Your files are saved, but not staged in Git.';
      const advice =
        plain && !changed
          ? error instanceof StagingNotConfirmedError ||
            reason === 'Could not stage all files.'
            ? ''
            : reason.replace(
                'Could not stage file in project',
                'Could not update the change list for a file',
              )
          : reason;
      const unsaved = leftUnsaved();
      setProblem(
        [detail, advice, unsaved].filter(Boolean).join(' '),
        unsaved ? titles.changesLeft : titles.stepLeft,
      );
    } finally {
      dispatch(setSavingCourse(false));
    }
  }, [
    close,
    dispatch,
    finish,
    getUnsavedFieldMessage,
    getUnsavedPartMessage,
    getKeptSlideMessage,
    gitRepoCommits,
    handleStageAll,
    isRepoConnectedToRemote,
    meta,
    notify,
    problem,
    pullReview,
    saveCourseFile,
    saveSlide,
    setProblem,
    source,
    store,
  ]);

  const endPull = async () => {
    if (isSavingCourse(store.getState())) return;
    dispatch(setSavingCourse(true));
    try {
      await handleEndReview();
      if ('commits' in pullReview) storeDecisions(pullReview.commits, null);
    } catch (error) {
      return setProblem(
        `The pull was not ended, and your text is still in the editor. ${errorMessage(error)}`,
        titles.failed,
        true,
      );
    } finally {
      dispatch(setSavingCourse(false));
    }
    return save();
  };

  useEffect(() => {
    if (started.current === request) return;
    started.current = request;
    if (active) setIssue(undefined);
    setCanClose(false);
    if (active && !leaving && !discard && !saving) {
      save().catch((error) => setProblem(errorMessage(error)));
    }
  }, [request, active, leaving, discard, saving, save, setProblem]);

  if ((!active && type) || (!leaving && !discard && !problem)) return null;
  const buttons = discard
    ? ['Cancel', canClose ? 'Close course' : 'Discard']
    : leaving
      ? [
          canClose ? 'Close course' : "Don't save",
          'Cancel',
          canEndPull ? endPullLabel : 'Save',
        ]
      : ['Close', canEndPull ? endPullLabel : 'Try again'];
  return (
    <ModalDialog
      inset
      testId={type || saveCourseFileModalId}
      maxWidth="xs"
      title={
        discard
          ? 'Discard unsaved changes?'
          : leaving
            ? 'Save your changes?'
            : issue?.title
      }
      dialogProps={{ open: true, fullWidth: true }}
      buttons={buttons}
      disabledButtons={blocked ? ["Don't save", 'Discard'] : []}
      disableSubmit={discard && blocked}
      disableButtons={saving}
      onEscape={close}
      handleAction={(index) => {
        const choice = buttons[index];
        if (choice === 'Cancel' || choice === 'Close') return close();
        if (choice === endPullLabel) return endPull();
        if (choice === 'Save' || choice === 'Try again') return save();
        return drop();
      }}
    >
      <Stack spacing={1}>
        {leaving && pendingLesson && (
          <Alert severity="warning">
            Leaving will lose the {pendingLesson}. Save keeps only changes
            already in the course.
          </Alert>
        )}
        {leaving &&
          !pendingLesson &&
          !problem &&
          `Your latest changes to ${title || 'this course'} aren't saved yet.`}
        {discard &&
          !problem &&
          `You will lose all unsaved edits to “${title}”, including text in open fields.`}
        {problem && <Alert severity="error">{problem}</Alert>}
        {(!leaving || problem) && (blocked || failed) && (
          <Alert severity="warning">{blocked ? incomplete : refused}</Alert>
        )}
      </Stack>
    </ModalDialog>
  );
}
