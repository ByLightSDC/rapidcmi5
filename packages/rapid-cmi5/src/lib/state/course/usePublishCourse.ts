import { useContext } from 'react';
import { useSelector } from 'react-redux';
import { useToaster } from '@rapid-cmi5/ui';
import { useRC5Prompts } from '../dialogs/useRC5Prompts';
import { GitContext } from '../session/GitContext';
import { courseHiddenMessage } from '../store/courseBuilderReducer';
import { RC5Context } from './RC5Context';

/** The outline and the editor header must export the same open course. */
export function usePublishCourse() {
  const { currentRepo, currentCourse } = useContext(GitContext);
  const { saveSlide } = useContext(RC5Context);
  const { promptDownloadCourseCMI5Zip } = useRC5Prompts();
  const hiddenMessage = useSelector(courseHiddenMessage);
  const displayToaster = useToaster();
  const canPublish = Boolean(currentRepo && currentCourse?.basePath);

  const isCourseShown = () => {
    if (!hiddenMessage) return true;
    displayToaster({
      message: hiddenMessage,
      severity: 'error',
      autoHideDuration: 8000,
    });
    return false;
  };

  const publishCourse = () => {
    if (!canPublish || !isCourseShown() || !saveSlide(true)) return;
    promptDownloadCourseCMI5Zip();
  };

  return { canPublish, publishCourse, isCourseShown, hiddenMessage };
}
