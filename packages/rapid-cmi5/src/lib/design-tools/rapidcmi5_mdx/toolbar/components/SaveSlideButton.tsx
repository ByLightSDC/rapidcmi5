import { CircularProgress, Tooltip } from '@mui/material';
import { Save } from 'lucide-react';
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
  isFirstSaveNeeded,
} from '../../../../state/store/courseBuilderReducer';
import { useRC5Prompts } from '../../../../state/dialogs/useRC5Prompts';
import { RC5Context } from '../../../../state/course/RC5Context';
import { MessageType } from '../../../../state/dialogs/CourseBuilderTypes';
import { useIsSlideEditPending } from '../../editors/useDebouncedDirtyFlag';
import { useSaveShortcut } from '../../editors/useSaveShortcut';

function useSaveSlide(editor?: LexicalEditor) {
  const { isGitLoaded } = useContext(GitContext);
  const isDirty = useSelector(isDisplayDirty);
  const needsFirstSave = useSelector(isFirstSaveNeeded);
  const pending = useIsSlideEditPending();
  const canSave = pending || isDirty || needsFirstSave;
  const { promptSaveCourseFile } = useRC5Prompts();
  const { saveSlide } = useContext(RC5Context);
  const notify = useToaster();
  const save = () => {
    showActivityErrors();
    // A cell or tab can still hold the only change until it loses focus.
    const pendingField = editor && hasUnsavedFieldDrafts(editor);
    if (!canSave && !pendingField) {
      notify({ message: 'No changes to save', severity: 'info' });
      return;
    }
    if (!isGitLoaded || !saveSlide(true)) return;
    promptSaveCourseFile(undefined, undefined, {
      notify: MessageType.remountLesson,
    });
  };
  useSaveShortcut(save);
  return { isGitLoaded, canSave, save };
}

export const SaveSlideButton = ({
  editor,
  iconOnly = false,
}: {
  editor?: LexicalEditor;
  iconOnly?: boolean;
}) => {
  const { isGitLoaded, canSave, save } = useSaveSlide(editor);
  return isGitLoaded ? (
    <ToolbarButton
      Icon={Save}
      disabled={!canSave}
      emphasized={canSave}
      variant="outlined"
      iconOnly={iconOnly}
      label="Save Files"
      onMouseDown={(event) => {
        // Let the dialog take focus directly from the slide. Nested fields
        // still need to commit their drafts on blur before a button save.
        if (editor?.getRootElement() === document.activeElement)
          event.preventDefault();
      }}
      onClick={save}
    >
      Save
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
