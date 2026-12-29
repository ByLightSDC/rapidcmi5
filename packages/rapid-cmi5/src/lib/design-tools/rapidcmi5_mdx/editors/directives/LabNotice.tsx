import { Alert } from '@mui/material';
import { useSelector } from 'react-redux';
import {
  courseDataCache,
  currentAu,
  currentBlock,
} from '../../../../state/store/courseBuilderReducer';
import {
  getLabProblem,
  isLessonRuleOn,
} from '../../../../features/scenarios/labProblems';
import { useLessonLabs } from '../../../../features/scenarios/useLessonLabs';

/** Tells the author at a lab that it cannot share the lesson with another. */
export function LabNotice({ isTeam }: { isTeam: boolean }) {
  const labs = useLessonLabs();
  const { blocks } = useSelector(courseDataCache);
  const block = useSelector(currentBlock);
  const au = useSelector(currentAu);
  const lesson = blocks[block]?.aus[au];
  const problem = getLabProblem(labs, isTeam && isLessonRuleOn(lesson));
  return problem ? (
    <Alert severity="warning" sx={{ marginBottom: 1 }}>
      {problem}
    </Alert>
  ) : null;
}
