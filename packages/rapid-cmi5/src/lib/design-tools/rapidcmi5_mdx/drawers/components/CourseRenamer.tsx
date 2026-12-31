import { useContext } from 'react';
import { useSelector } from 'react-redux';
import { useToaster } from '@rapid-cmi5/ui';
import { AuthorError } from '../../../../services/course/authorError';
import { RC5Context } from '../../../../state/course/RC5Context';
import {
  courseDataCache,
  currentAu,
  currentBlock,
} from '../../../../state/store/courseBuilderReducer';
import { Renamer } from './Renamer';

export function CourseRenamer({
  anchor,
  onClose,
}: {
  anchor: HTMLElement;
  onClose: () => void;
}) {
  const { changeCourseName, saveSlide } = useContext(RC5Context);
  const courseData = useSelector(courseDataCache);
  const currentBlockIndex = useSelector(currentBlock);
  const currentAuIndex = useSelector(currentAu);
  const displayToaster = useToaster();
  const updateCourseName = async (newName: string) => {
    try {
      // The rename writes the stored slide, so the typed text is stored first.
      if (!saveSlide()) return;
      await changeCourseName(newName);
    } catch (error) {
      console.error('Failed to rename course', error);
      displayToaster({
        message:
          error instanceof AuthorError
            ? error.message
            : 'Failed to rename course. Please check the course folder.',
        severity: 'error',
        autoHideDuration: 8000,
      });
    }
  };

  return (
    <Renamer
      anchor={anchor}
      requireConfirmation
      element={{
        id: '',
        block: currentBlockIndex,
        lesson: currentAuIndex,
        name: courseData?.courseTitle || '',
        parent: '',
        children: [],
      }}
      onClose={onClose}
      onSave={updateCourseName}
    />
  );
}
