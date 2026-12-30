import { Stack, Typography } from '@mui/material';
import { QuizChoice } from '../../QuizChoice';
import { useEffect, useState } from 'react';
import { QuizOption, QuizQuestion } from '@rapid-cmi5/cmi5-build-common';

function SelectAll({
  question,
  handlePickAnswer,
  currentQuestion,
  currentAnswers,
  isCorrect,
  isGraded,
}: {
  question: QuizQuestion;
  handlePickAnswer: (answerIndex: number) => void;
  currentQuestion: number;
  currentAnswers: number[];
  isCorrect?: boolean;
  isGraded: boolean;
}) {
  const [options, setOptions] = useState<QuizOption[]>([]);
  const [displayAnswers, setDisplayAnswers] = useState<number[]>([]);

  /**
   * UE to initially shuffle the choices and set the correct answers to display on review
   */

  useEffect(() => {
    if (!isGraded && question.typeAttributes?.shuffleAnswers === true) {
      const questionOptions = question.typeAttributes?.options
        ? question.typeAttributes?.options
        : [];
      const arr = question.typeAttributes?.options
        ? [...question.typeAttributes.options]
        : [];
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
      }

      const shuffledAnswers: number[] = [];
      if (
        questionOptions.length > 0 &&
        currentAnswers &&
        currentAnswers.length > 0
      ) {
        for (let i = 0; i < currentAnswers.length; i++) {
          const displayIndex = arr.findIndex(
            (option) => option.text === questionOptions[currentAnswers[i]].text,
          );
          if (displayIndex !== -1) {
            shuffledAnswers.push(displayIndex);
          }
        }
      }
      setDisplayAnswers(shuffledAnswers);
      setOptions(arr);
    } else {
      setDisplayAnswers(currentAnswers || []);
      setOptions(question.typeAttributes?.options || []);
    }
  }, [currentQuestion, question.typeAttributes?.options]);

  //need to switch back / forth between the shuffled index and the "real" index
  const onAnswerClick = (index: number) => {
    // toggle display answer
    const updatedAnswers = displayAnswers.includes(index)
      ? displayAnswers.filter((a) => a !== index) // remove
      : [...displayAnswers, index]; // add

    setDisplayAnswers(updatedAnswers);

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

  if (options === undefined) {
    return <h1>Error</h1>;
  }

  return (
    <Stack spacing={1}>
      {options.map((option, index) => (
        <QuizChoice
          key={index}
          type="checkbox"
          name={`question-${currentQuestion}`}
          checked={displayAnswers.includes(index)}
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
          <div>
            <Typography variant="body2">The Correct Answers are:</Typography>
            {options.map(
              (option, i) =>
                option.correct && (
                  <Typography key={i} variant="body2">
                    • {option.text}
                  </Typography>
                ),
            )}
          </div>
        ))}
    </Stack>
  );
}

export default SelectAll;
