import CloseIcon from '@mui/icons-material/Close';
import DoneIcon from '@mui/icons-material/Done';
import { Typography } from '@mui/material';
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
  isCorrect: boolean;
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
    <div>
      {options.map((option: QuizOption, index: number) => {
        return (
          <label key={index}>
            {isGraded && index === displayAnswer && (
              <div style={{ position: 'sticky', width: '0px', height: '0px' }}>
                <div style={{ position: 'absolute', right: 0 }}>
                  {option.correct ? (
                    <DoneIcon color="success" />
                  ) : (
                    <CloseIcon color="error" />
                  )}
                </div>
              </div>
            )}
            {/* sr-only keeps the radio in the tab order (a display:none input cannot
                be reached with the keyboard); "peer" lets the visible option below
                show a focus ring when the radio has keyboard focus. */}
            <input
              disabled={isGraded}
              className="sr-only peer"
              checked={displayAnswer === index}
              onChange={() => onAnswerClick(index)}
              type="radio"
              name={`${groupName}-${currentQuestion}`}
              value={option.text}
            />

            <div
              className={`py-2 px-5 my-3 rounded-lg border hover:border-blue-600
          cursor-pointer transition-colors duration-150
          peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400
          ${
            displayAnswer === index
              ? 'bg-blue-600 border-blue-600 text-white'
              : 'bg-[color-mix(in_srgb,currentColor_5%,transparent)] border-[color-mix(in_srgb,currentColor_18%,transparent)]'
          }`}
            >
              {option.text}
            </div>
          </label>
        );
      })}

      {isGraded && (
        <Typography
          align="center"
          sx={{ width: '100%', paddingRight: '24px', textAlign: 'center' }}
          variant="body2"
          color="text.primary"
        >
          {isCorrect
            ? 'Your Answer is Correct'
            : `The Correct Answer is ${theCorrectAnswer}`}
        </Typography>
      )}
    </div>
  );
}

export default QuestionMultipleChoice;
