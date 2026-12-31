import { CircularProgress, Tooltip } from '@mui/material';
import { FileWarning, Hourglass, Save } from 'lucide-react';
import type { LexicalEditor } from 'lexical';
import { useContext } from 'react';
import { useSelector } from 'react-redux';
import {
  ToolbarButton,
  controlSizes,
  hasUnsavedFieldDrafts,
  useToaster,
  showActivityErrors,
} from '@rapid-cmi5/ui';
import { GitContext } from '../../../../state/session/GitContext';
import {
  isDisplayDirty,
  isSavingCourse,
  lastSaveFailed,
  hasPendingStage,
  isFirstSaveNeeded,
} from '../../../../state/store/courseBuilderReducer';
import { useRC5Prompts } from '../../../../state/dialogs/useRC5Prompts';
import { RC5Context } from '../../../../state/course/RC5Context';
import { useIsSlideEditPending } from '../../editors/useDebouncedDirtyFlag';
import { useSaveShortcut } from '../../editors/useSaveShortcut';

function useSaveSlide(editor?: LexicalEditor) {
  const { isGitLoaded } = useContext(GitContext);
  const isDirty = useSelector(isDisplayDirty);
  const needsFirstSave = useSelector(isFirstSaveNeeded);
  const pending = useIsSlideEditPending();
  const saving = useSelector(isSavingCourse);
  const retry = useSelector(hasPendingStage);
  const failed = useSelector(lastSaveFailed);
  const canSave =
    !saving && (pending || isDirty || needsFirstSave || retry || failed);
  const { promptSaveCourseFile } = useRC5Prompts();
  const { saveSlide } = useContext(RC5Context);
  const notify = useToaster();
  const save = () => {
    showActivityErrors();
    // A cell or tab can still hold the only change until it loses focus.
    const pendingField = editor && hasUnsavedFieldDrafts(editor);
    if (saving) return;
    if (!canSave && !pendingField) {
      notify({ message: 'No changes to save', severity: 'info' });
      return;
    }
    if (!isGitLoaded || !saveSlide(true)) return;
    promptSaveCourseFile();
  };
  useSaveShortcut(save);
  return { isGitLoaded, canSave, saving, failed, save };
}

export const SaveSlideButton = ({
  editor,
  iconOnly = false,
}: {
  editor?: LexicalEditor;
  iconOnly?: boolean;
}) => {
  const { isGitLoaded, canSave, saving, failed, save } = useSaveSlide(editor);
  return isGitLoaded ? (
    <ToolbarButton
      Icon={saving ? Hourglass : failed ? FileWarning : Save}
      hint={
        saving ? 'Saving' : failed ? 'The last save failed. Try again.' : 'Save'
      }
      aria-description={
        failed && !saving ? 'The last save failed. Try again.' : undefined
      }
      disabled={!canSave}
      emphasized={canSave}
      variant="outlined"
      iconOnly={iconOnly}
      label={saving ? 'Saving' : 'Save Files'}
      onMouseDown={(event) => event.preventDefault()}
      onClick={save}
    >
      {saving ? 'Saving…' : 'Save'}
    </ToolbarButton>
  ) : (
    <Tooltip title="Initializing Git repository">
      <CircularProgress
        aria-label="Preparing to save"
        size={controlSizes.icon}
      />
    </Tooltip>
  );
};
