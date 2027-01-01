import { useContext, useEffect, useState } from 'react';
import { useSelector } from 'react-redux';
import { showActivityErrors } from '@rapid-cmi5/ui';
import { SaveLine } from '../../../../app/SaveState';
import { RC5Context } from '../../../../state/course/RC5Context';
import { useRC5Prompts } from '../../../../state/dialogs/useRC5Prompts';
import {
  courseSavedAt,
  shouldAnnounceSaveInOutline,
  hasPendingStage,
  isSavingCourse,
  lastSaveFailed,
} from '../../../../state/store/courseBuilderReducer';
import { useIsFieldEditPending } from '../../editors/useDebouncedDirtyFlag';
import {
  useHasChangesToSave,
  useHasEditToSave,
} from '../../editors/useHasChangesToSave';

/** A save that ends sooner than this only shows its result. */
const slowSave = 500;

/** How often the line looks whether a new day has started. */
const dayCheck = 60_000;

function useIsSavingSlowly() {
  const saving = useSelector(isSavingCourse);
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!saving) return;
    const timer = setTimeout(() => setSlow(true), slowSave);
    return () => {
      clearTimeout(timer);
      setSlow(false);
    };
  }, [saving]);
  return saving && slow;
}

/** Draws the line again once the day has changed, so that an old time gets its date. */
function useToday() {
  const [today, setToday] = useState(() => new Date().toDateString());
  useEffect(() => {
    const timer = setInterval(
      () => setToday(new Date().toDateString()),
      dayCheck,
    );
    return () => clearInterval(timer);
  }, []);
  return today;
}

/**
 * Says below the outline whether the files hold the open course, and since
 * when. While Save is off, only the text of a field can be left unsaved,
 * because its block refuses it.
 */
export function SavedLine() {
  const saving = useIsSavingSlowly();
  const running = useSelector(isSavingCourse);
  const failed = useSelector(lastSaveFailed);
  const isStageLeft = useSelector(hasPendingStage);
  const hasEdit = useHasEditToSave();
  const hasChanges = useHasChangesToSave();
  const hasFieldEdit = useIsFieldEditPending();
  const announce = useSelector(shouldAnnounceSaveInOutline);
  const savedAt = useSelector(courseSavedAt);
  const today = useToday();
  const { saveSlide } = useContext(RC5Context);
  const { promptSaveCourseFile } = useRC5Prompts();
  const retry = () => {
    showActivityErrors();
    if (saveSlide(true)) promptSaveCourseFile();
  };

  if (saving) return <SaveLine kind="saving" onRetry={retry} />;
  const written = savedAt === undefined ? undefined : new Date(savedAt);
  const time = written?.toLocaleString([], {
    dateStyle: written.toDateString() === today ? undefined : 'medium',
    timeStyle: 'short',
  });
  // Only the files are certain to hold the course while nothing else waits.
  const isWritten = time !== undefined && !hasEdit && !hasFieldEdit;
  if (failed)
    return isWritten && isStageLeft ? (
      // A save that still runs can finish the step.
      <SaveLine
        kind="saved"
        time={time}
        hasStepLeft={!running}
        onRetry={retry}
      />
    ) : (
      <SaveLine kind="failed" onRetry={retry} />
    );
  if (hasChanges) return <SaveLine kind="editing" onRetry={retry} />;
  if (hasFieldEdit) return <SaveLine hasFieldLeft onRetry={retry} />;
  return isWritten ? (
    <SaveLine
      kind="saved"
      time={time}
      announce={announce}
      running={running}
      onRetry={retry}
    />
  ) : (
    <SaveLine onRetry={retry} />
  );
}
