import { CircularProgress, Tooltip } from '@mui/material';
import { Save } from 'lucide-react';
import { useContext } from 'react';
import { useSelector } from 'react-redux';
import { ToolbarButton, controlSizes } from '@rapid-cmi5/ui';
import { GitContext } from '../../../../state/session/GitContext';
import {
  isDisplayDirty,
  isFirstSaveNeeded,
} from '../../../../state/store/courseBuilderReducer';
import { useRC5Prompts } from '../../../../state/dialogs/useRC5Prompts';
import { RC5Context } from '../../../../state/course/RC5Context';
import { MessageType } from '../../../../state/dialogs/CourseBuilderTypes';
import { useIsSlideEditPending } from '../../editors/useDebouncedDirtyFlag';

export function useSaveSlide() {
  const { isGitLoaded } = useContext(GitContext);
  const isDirty = useSelector(isDisplayDirty);
  const needsFirstSave = useSelector(isFirstSaveNeeded);
  const pending = useIsSlideEditPending();
  const canSave = pending || isDirty || needsFirstSave;
  const { promptSaveCourseFile } = useRC5Prompts();
  const { saveSlide } = useContext(RC5Context);
  const save = () => {
    if (!isGitLoaded || !canSave || !saveSlide(true)) return;
    promptSaveCourseFile(undefined, undefined, {
      notify: MessageType.remountLesson,
    });
  };
  return { isGitLoaded, canSave, save };
}

export const SaveSlideButton = ({
  iconOnly = false,
}: {
  iconOnly?: boolean;
}) => {
  const { isGitLoaded, canSave, save } = useSaveSlide();
  return isGitLoaded ? (
    <ToolbarButton
      Icon={Save}
      disabled={!canSave}
      emphasized={canSave}
      variant="outlined"
      iconOnly={iconOnly}
      label="Save Files"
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
