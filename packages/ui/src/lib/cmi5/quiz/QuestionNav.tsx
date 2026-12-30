import {
  List,
  ListItem,
  ListItemButton,
  Stack,
  Typography,
} from '@mui/material';
import { Check, Pencil, TriangleAlert, X } from 'lucide-react';
import { QuizContent } from '@rapid-cmi5/cmi5-build-common';
import { ResultBadge } from './ResultBadge';
import { ToolButton } from '../../inputs/buttons/ToolButton';
import { activityLayout } from '../../styles/theme/activities';
import { controlSizes } from '../../styles/theme';

export type QuestionNavProps = {
  unansweredQuestions: number[];
  getGrade?: (index: number) => boolean | undefined;
  content: QuizContent;
  setShowQuestionNav: (show: boolean) => void;
  goToQuestion: (question: number) => void;
  currentQuestion: number;
};
export default function QuestionNav({
  content,
  unansweredQuestions,
  getGrade,
  setShowQuestionNav,
  goToQuestion,
  currentQuestion,
}: QuestionNavProps) {
  const count = unansweredQuestions.length;
  const title =
    count === 0
      ? 'All Questions Answered...'
      : count === 1
        ? '1 Question Unanswered...'
        : `${count} Questions Unanswered...`;
  return (
    <Stack mt={2}>
      <Stack direction="row" alignItems="center" gap={1}>
        <Typography variant="subtitle1" flex={1}>
          {getGrade ? 'Review Answers' : title}
        </Typography>
        <ToolButton
          label={getGrade ? 'Close Question Nav' : 'Close Navigation'}
          Icon={X}
          onClick={() => setShowQuestionNav(false)}
        />
      </Stack>
      {!getGrade && !count && (
        <Typography variant="body2">
          Edit Your Answers or Click Submit
        </Typography>
      )}
      <List disablePadding>
        {content.questions.map((question, index) => {
          const number = index + 1;
          const unanswered = unansweredQuestions.includes(number);
          const correct = getGrade?.(index);
          const Icon = unanswered ? TriangleAlert : Check;
          return (
            <ListItem key={index} disablePadding>
              <ListItemButton
                component="button"
                type="button"
                divider
                aria-label={
                  getGrade
                    ? `View question ${number}, ${correct === undefined ? 'not graded' : correct ? 'correct' : 'not correct'}`
                    : `Edit question ${number}${unanswered ? ', not answered' : ''}`
                }
                aria-current={currentQuestion === index || undefined}
                selected={currentQuestion === index}
                sx={{ ...activityLayout.target, gap: 1, width: '100%' }}
                onClick={() => goToQuestion(number)}
              >
                {!getGrade && (
                  <Icon
                    size={controlSizes.smallIcon}
                    color={
                      unanswered ? 'var(--rc-warning)' : 'var(--rc-success)'
                    }
                  />
                )}
                <Typography variant="body2">Q{number}</Typography>
                <Typography variant="body2" noWrap flex={1}>
                  {question.question}
                </Typography>
                {getGrade ? (
                  <ResultBadge correct={correct} />
                ) : (
                  <Pencil size={controlSizes.smallIcon} />
                )}
              </ListItemButton>
            </ListItem>
          );
        })}
      </List>
    </Stack>
  );
}
