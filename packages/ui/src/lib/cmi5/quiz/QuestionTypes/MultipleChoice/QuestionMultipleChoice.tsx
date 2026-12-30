import { Stack, Typography } from '@mui/material';
import { QuizChoice } from '../../QuizChoice';
import { QuizQuestion, QuizOption } from '@rapid-cmi5/cmi5-build-common';
import { useEffect, useId, useState } from 'react';

function QuestionMultipleChoice({
  question,
  handlePickAnswer,
  currentQuestion,
  currentAnswer,
  correctAnswer,
  isCorrect,
  isGraded,
}: {
  question: QuizQuestion;
  handlePickAnswer: (answerIndex: number) => void;
  currentQuestion: number;
  currentAnswer: number;
  correctAnswer: string;
  isCorrect?: boolean;
  isGraded: boolean;
}) {
  // Two quizzes can be on one slide, and each needs its own group of choices.
  const groupName = useId();
  const [options, setOptions] = useState<QuizOption[]>([]);
  const [displayAnswer, setDisplayAnswer] = useState<number | null>(null);

  /**
   * UE to initially shuffle the choices and set the correct answers to display on review
   */

  useEffect(() => {
    if (!isGraded && question.typeAttributes?.shuffleAnswers === true) {
      const arr = question.typeAttributes?.options
        ? [...question.typeAttributes.options]
        : [];
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }

      let shuffledAnswer = currentAnswer;
      if (
        question.typeAttributes?.options &&
        typeof currentAnswer === 'number' &&
        currentAnswer !== -1
      ) {
        const currentOption = question.typeAttributes.options[currentAnswer];
        shuffledAnswer = currentOption
          ? arr.findIndex((option) => option.text === currentOption.text)
          : -1;
      }
      setDisplayAnswer(shuffledAnswer);
      setOptions(arr);
    } else {
      setDisplayAnswer(currentAnswer);
      setOptions(question.typeAttributes?.options || []);
    }
  }, [currentQuestion, question.typeAttributes?.options]);

  if (options === undefined) {
    return <h1>Error</h1>;
  }

  const theCorrectAnswer =
    correctAnswer || options.find((opt: QuizOption) => opt.correct)?.text;

  //need to switch back / forth between the shuffled index and the "real" index
  const onAnswerClick = (index: number) => {
    setDisplayAnswer(index);
    if (question.typeAttributes?.shuffleAnswers === true) {
      const answerText = options[index].text;
      const orderedIndex = question.typeAttributes.options // check to keep typscript happy
        ? question.typeAttributes.options.findIndex(
            (option) => option.text === answerText,
          )
        : 0;
      handlePickAnswer(orderedIndex);
    } else {
      handlePickAnswer(index);
    }
  };

  return (
    <Stack spacing={1}>
      {options.map((option, index) => (
        <QuizChoice
          key={index}
          type="radio"
          name={`${groupName}-${currentQuestion}`}
          checked={displayAnswer === index}
          disabled={isGraded}
          correct={
            isCorrect === undefined ? undefined : option.correct === true
          }
          text={option.text}
          onChange={() => onAnswerClick(index)}
        />
      ))}
      {isGraded &&
        isCorrect !== undefined &&
        (isCorrect ? (
          <Typography variant="body2">Your Answer is Correct</Typography>
        ) : (
          <Typography variant="body2">
            The Correct Answer is {theCorrectAnswer}
          </Typography>
        ))}
    </Stack>
  );
}

export default QuestionMultipleChoice;
