import {
  createContext,
  ReactNode,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { ModalDialog } from '@rapid-cmi5/ui';
import { errorMessage } from '../services/git/gitErrors';
import { unsavedFile } from '../services/storage/unsavedText';
import { RC5Context } from '../state/course/RC5Context';
import { ViewModeEnum } from '../state/dialogs/CourseBuilderTypes';
import { useRC5Prompts } from '../state/dialogs/useRC5Prompts';
import { GitContext } from '../state/session/GitContext';
import {
  changeViewMode,
  currentViewMode,
} from '../state/store/courseBuilderReducer';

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
          title={direct ? 'Save File' : 'Save Changes First?'}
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

/** Captures the active editor before leaving its view. */
export function useLeaveStep() {
  const dispatch = useDispatch();
  const view = useSelector(currentViewMode);
  const { storageEnd } = useContext(GitContext);
  const { saveSlide } = useContext(RC5Context);
  const { promptNavAway } = useRC5Prompts();
  const ask = useFileStep();

  return async (destination: ViewModeEnum) => {
    if (view === destination) return;
    if (view === ViewModeEnum.Designer) {
      if (!saveSlide()) return;
      // A lost store takes no save, so the way to Projects does not offer one.
      const canSave =
        destination !== ViewModeEnum.RepoSelector || storageEnd !== 'lost';
      promptNavAway(destination, canSave);
      return;
    }
    if (!(await ask('navigate'))) return;
    dispatch(changeViewMode(destination));
  };
}
