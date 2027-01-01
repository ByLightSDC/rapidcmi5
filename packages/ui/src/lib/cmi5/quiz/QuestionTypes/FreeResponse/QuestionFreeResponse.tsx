import { useEffect, useState } from 'react';
import { Stack, TextField, Typography } from '@mui/material';

import { QuizQuestion, QuestionResponse } from '@rapid-cmi5/cmi5-build-common';

function FreeResponse({
  question,
  handlePickAnswer,
  currentQuestion,
  currentAnswer,
  correctAnswer,
  isCorrect,
  isGraded,
}: {
  question: QuizQuestion;
  handlePickAnswer: (answer: string) => void;
  currentQuestion: number;
  currentAnswer: string;
  correctAnswer: string;
  isCorrect?: boolean;
  isGraded: boolean;
}) {
  const [userInput, setUserInput] = useState<string | number>(
    currentAnswer ?? '',
  );

  useEffect(() => {
    setUserInput(currentAnswer ?? '');
  }, [currentQuestion, currentAnswer]); // Update userInput when currentQuestion or currentAnswer changes

  function handleChange(event: React.ChangeEvent<HTMLInputElement>) {
    const currentText = event.target.value;
    setUserInput(currentText);
    handlePickAnswer(currentText);
  }
  return (
    <div>
      <Stack direction="row">
        <TextField
          slotProps={{
            input: {
              sx: {
                minHeight: 'var(--rc-touch-height)',
                fontSize: 'var(--rc-learner-action-text)',
                lineHeight: 1.5,
                px: 1.5,
              },
            },
            inputLabel: { shrink: true }, // always put label above box even if empty
            htmlInput: { 'aria-label': 'Your answer' },
          }}
          helperText={
            question.type === QuestionResponse.Number
              ? 'Enter a number only.'
              : undefined
          }
          autoComplete="off"
          type="text"
          fullWidth={true}
          margin="none"
          variant="outlined"
          minRows={1}
          maxRows={2}
          multiline={true}
          name={`question-${currentQuestion}`}
          placeholder="Your Answer..."
          value={userInput}
          size="small"
          disabled={isGraded}
          onChange={handleChange}
          autoFocus
        />
      </Stack>

      {isGraded && isCorrect === false && (
        <Typography align="center" variant="body2" color="text.primary">
          The Correct Answer is {correctAnswer}
        </Typography>
      )}
    </div>
  );
}

export default FreeResponse;
