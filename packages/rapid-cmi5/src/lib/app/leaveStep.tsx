import {
  createContext,
  ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useDispatch, useSelector, useStore } from 'react-redux';
import { modal, ModalDialog } from '@rapid-cmi5/ui';
import { errorMessage } from '../services/git/gitErrors';
import { unsavedFile } from '../services/storage/unsavedText';
import { RC5Context } from '../state/course/RC5Context';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import { saveCourseFileModalId } from '../state/dialogs/constants';
import { useRC5Prompts } from '../state/dialogs/useRC5Prompts';
import { GitContext } from '../state/session/GitContext';
import { isHoldingFiles } from '../state/session/useGitRepoStatus';
import {
  changeViewMode,
  currentViewMode,
  isDisplayDirty,
  isSavingCourse,
} from '../state/store/courseBuilderReducer';
import type { RootState } from '../state/store/store';
import type { CloseProjectResult, EditorActions } from './hostOptions';

type FileAction = 'navigate' | 'refresh' | 'save';

type Request = {
  file: NonNullable<ReturnType<typeof unsavedFile>>;
  resolve: (leave: boolean) => void;
  action: FileAction;
};

const FileStep = createContext<(action?: FileAction) => Promise<boolean>>(
  async () => !unsavedFile(),
);

export const useFileStep = () => useContext(FileStep);

/** Keeps the question mounted even if a save rebuilds the file tree. */
export function FileStepProvider({ children }: { children: ReactNode }) {
  const pending = useRef<Request>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const writing = useRef(false);

  useEffect(
    () => () => {
      pending.current?.resolve(false);
      pending.current = undefined;
    },
    [],
  );

  const finish = (leave: boolean) => {
    pending.current?.resolve(leave);
    pending.current = undefined;
    setOpen(false);
  };

  const choose = async (index: number) => {
    const request = pending.current;
    if (!request || writing.current) return;
    // Replacing text in an editor that is about to unmount starts another round of highlighting.
    if (index === 0 && request.action === 'refresh') request.file.discard();
    if (index !== 2) return finish(index === 0);
    writing.current = true;
    setSaving(true);
    setError('');
    try {
      await request.file.save();
      if (pending.current === request) finish(true);
    } catch (error) {
      if (pending.current === request)
        setError(errorMessage(error, 'Could not save the file.'));
    } finally {
      writing.current = false;
      setSaving(false);
    }
  };

  const ask = async (action: FileAction = 'refresh') => {
    if (pending.current) return false;
    const file = unsavedFile();
    if (!file) return true;
    const answer = new Promise<boolean>((resolve) => {
      pending.current = { file, resolve, action };
    });
    setError('');
    setOpen(true);
    if (action === 'save') await choose(2);
    return answer;
  };

  const direct = pending.current?.action === 'save';
  return (
    <FileStep.Provider value={ask}>
      {children}
      {open && (
        <ModalDialog
          title={direct ? 'Save File' : 'Save your changes?'}
          message={
            saving
              ? 'Saving file…'
              : error
                ? undefined
                : 'The open file has changes that are not saved.'
          }
          buttons={
            direct
              ? saving
                ? []
                : ['Cancel', 'Save']
              : ['Discard', 'Cancel', 'Save']
          }
          handleAction={(index) => choose(direct ? index + 1 : index)}
          disableButtons={saving}
          alertMessage={error}
          dialogProps={{
            open,
            onClose: (_, reason) => {
              if (reason === 'escapeKeyDown') return choose(1);
              return undefined;
            },
          }}
        />
      )}
    </FileStep.Provider>
  );
}

/**
 * How a move began. A dialog answers later, and the view tells then whether
 * the author left.
 */
type LeaveResult = 'moved' | 'asking' | 'stayed';

/** Captures the active editor before leaving its view. */
export function useLeaveStep() {
  const dispatch = useDispatch();
  const store = useStore<RootState>();
  const view = useSelector(currentViewMode);
  const { storageEnd, pullReview } = useContext(GitContext);
  const { saveSlide, getUnsavedFieldMessage, pendingLesson } =
    useContext(RC5Context);
  const { promptNavAway } = useRC5Prompts();
  const ask = useFileStep();

  return async (destination: ViewModeEnum): Promise<LeaveResult> => {
    if (isSavingCourse(store.getState())) return 'stayed';
    if (view === destination) return 'moved';
    if (
      view === ViewModeEnum.Designer ||
      (view === ViewModeEnum.Changes &&
        destination !== ViewModeEnum.Designer &&
        getUnsavedFieldMessage())
    ) {
      // A lost store takes no save, so the way to Projects does not offer one.
      // Neither does a project with an open review. Its slide keeps the text.
      const canSave =
        destination === ViewModeEnum.Changes
          ? !isHoldingFiles(pullReview)
          : destination !== ViewModeEnum.RepoSelector || storageEnd !== 'lost';
      // The next step asks once about a field with refused text.
      if (!saveSlide(true)) return 'stayed';
      promptNavAway(destination, canSave);
      return currentViewMode(store.getState()) === destination
        ? 'moved'
        : 'asking';
    }
    if (!(await ask('navigate'))) return 'stayed';
    // A slide can wait with its text behind another view, and only the way out
    // of the project loses it.
    if (
      destination === ViewModeEnum.RepoSelector &&
      storageEnd !== 'lost' &&
      (pendingLesson || isDisplayDirty(store.getState()))
    ) {
      promptNavAway(destination);
      return 'asking';
    }
    dispatch(changeViewMode(destination));
    return 'moved';
  };
}

const stayed: CloseProjectResult = {
  closed: false,
  reason: 'The project stays open, because it has changes that are not saved.',
};

/**
 * Leaves the project and tells how that ended. It lives above the frame, which
 * is gone when the start screen shows.
 */
export function useCloseProject(): EditorActions['closeProject'] {
  const leave = useLeaveStep();
  const isClosed = useSelector(currentViewMode) === ViewModeEnum.RepoSelector;
  const question = useSelector(modal).type;
  const isAsking = question === saveCourseFileModalId;
  const waiting = useRef<((result: CloseProjectResult) => void)[]>([]);

  // The dialog closes and the view changes in one step, so both are final here.
  useEffect(() => {
    if (isAsking && !isClosed) return;
    const result: CloseProjectResult = isClosed ? { closed: true } : stayed;
    waiting.current.splice(0).forEach((resolve) => resolve(result));
  }, [isAsking, isClosed]);
  useEffect(
    () => () => waiting.current.splice(0).forEach((resolve) => resolve(stayed)),
    [],
  );

  return async () => {
    const result = await leave(ViewModeEnum.RepoSelector);
    if (result === 'moved') return { closed: true };
    if (result === 'stayed') return stayed;
    return new Promise((resolve) => waiting.current.push(resolve));
  };
}
