import { Stack, Typography } from '@mui/material';
import { QuizChoice } from '../../QuizChoice';
import { useId } from 'react';

function TrueFalse({
  handlePickAnswer,
  currentQuestion,
  currentAnswer,
  correctAnswer,
  isCorrect,
  isGraded,
}: {
  handlePickAnswer: (answer: string) => void;
  currentQuestion: number;
  currentAnswer: string;
  correctAnswer: string;
  isCorrect?: boolean;
  isGraded: boolean;
}) {
  // Two quizzes can be on one slide, and each needs its own group of choices.
  const groupName = useId();

  return (
    <Stack spacing={1}>
      {['True', 'False'].map((option, index) => (
        <QuizChoice
          key={index}
          type="radio"
          name={`${groupName}-${currentQuestion}`}
          checked={currentAnswer === option.toLowerCase()}
          disabled={isGraded}
          correct={
            isCorrect === undefined
              ? undefined
              : String(correctAnswer).trim().toLowerCase() ===
                option.toLowerCase()
          }
          text={option}
          onChange={() => handlePickAnswer(option.toLowerCase())}
        />
      ))}
      {isGraded &&
        isCorrect !== undefined &&
        (isCorrect ? (
          <Typography variant="body2">Your Answer is Correct</Typography>
        ) : (
          <Typography variant="body2">
            The Correct Answer is {correctAnswer}
          </Typography>
        ))}
    </Stack>
  );
}

export default TrueFalse;
