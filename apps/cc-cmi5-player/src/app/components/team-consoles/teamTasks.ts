import type {
  AutoGraderMetadata,
  DeployedAutoGrader,
} from '@rapid-cmi5/range-data-access';
import { compareAutoGraders } from '../scenario/compareAutoGraders';

export function teamTasks(rows: DeployedAutoGrader[]) {
  const tasks = rows
    .map(({ uuid, autograder }) => {
      const meta = (autograder.metadata as AutoGraderMetadata | undefined)
        ?.rangeOsUI?.quizQuestion;
      return {
        uuid,
        name: autograder.name || '',
        questionId: meta?.questionId,
        question: meta?.question || '',
      };
    })
    .sort(compareAutoGraders);
  const completed = new Set(
    rows.filter((row) => row.result?.success).map((row) => row.uuid),
  );
  return { tasks, completed };
}
