import { useSelector } from 'react-redux';
import {
  hasPendingStage,
  isDisplayDirty,
  isFirstSaveNeeded,
  lastSaveFailed,
} from '../../../state/store/courseBuilderReducer';
import { useIsSlideEditPending } from './useDebouncedDirtyFlag';

/** Whether the files lack something that a save can write. */
export function useHasEditToSave() {
  const pending = useIsSlideEditPending();
  const dirty = useSelector(isDisplayDirty);
  const needsFirstSave = useSelector(isFirstSaveNeeded);
  return pending || dirty || needsFirstSave;
}

/** Whether a save has something to do, such as an edit or a step that failed. */
export function useHasChangesToSave() {
  const hasEdit = useHasEditToSave();
  const retry = useSelector(hasPendingStage);
  const failed = useSelector(lastSaveFailed);
  return hasEdit || retry || failed;
}
