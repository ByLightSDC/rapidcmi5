import {
  AnswerType,
  CTFContent,
  CTFDisplay,
} from '@rapid-cmi5/cmi5-build-common';
import { MutableRefObject, RefObject, useEffect } from 'react';
import { TextField } from '@mui/material';

/* Icons */
import ArrowBackIosIcon from '@mui/icons-material/ArrowBackIos';
import ArrowForwardIosIcon from '@mui/icons-material/ArrowForwardIos';

import { Stack } from '@mui/material';
import { ButtonIcon } from '../../utility/buttons';
import { isInputMethodKey } from '../../utility/keyboard';

/**
 * Says that the learner is in another field, or in a console.
 * A button, a link and the page around the answer may lose the focus to it.
 */
export function isInAnotherField(answer: HTMLElement | null) {
  const { activeElement } = document;
  return (
    !!activeElement &&
    !activeElement.contains(answer) &&
    !activeElement.matches('button, a, [role="button"]')
  );
}

/**
 * QuestionInput
 * @param param0
 * @returns
 */
export function QuestionInput({
  answer = '',
  answerRef: inputRef,
  currentGrades,
  display,
  handleNextQuestion,
  handlePreviousQuestion,
  handleAnswerChange,
  handleSubmitAnswer,
  hintId,
  numQuestions = -1,
  ownQuestion,
  questionIndex,
  questions,
}: {
  answer?: AnswerType;
  answerRef: RefObject<HTMLInputElement>;
  currentGrades: Record<string, 0 | 1>;
  handleNextQuestion: () => void;
  handlePreviousQuestion: () => void;
  handleAnswerChange: (input: AnswerType) => void;
  handleSubmitAnswer: (input: AnswerType) => void;
  display?: CTFDisplay;
  hintId?: string;
  numQuestions: number;
  ownQuestion: MutableRefObject<number | null>;
  questionIndex: number;
  questions: CTFContent['questions'];
}) {
  const label = display?.shouldNumberQuestions
    ? `Answer #${questionIndex + 1}`
    : 'Answer';
  const { question } = questions[questionIndex];
  /** The number tells questions apart that have no text or the same text. */
  const isOwnText =
    !!question && questions.filter((q) => q.question === question).length === 1;
  const name = isOwnText ? label : `Answer #${questionIndex + 1}`;
  // A correct answer cannot be written over. A closed field cannot take the focus,
  // so this must be right as soon as the question is shown.
  const isInputEnabled = currentGrades[questionIndex] !== 1;

  /**
   * Select the answer when the active question changes.
   * In some browsers this also moves the focus. A question of this activity takes it from
   * another field until the learner presses a key or the pointer, so that a slide opens
   * in its last activity. After that the field the learner chose keeps it.
   */
  useEffect(() => {
    if (ownQuestion.current !== questionIndex) ownQuestion.current = null;
    const isOwn = ownQuestion.current !== null;
    let hasActed = false;
    const noteAction = () => (hasActed = true);
    document.addEventListener('pointerdown', noteAction, true);
    document.addEventListener('keydown', noteAction, true);
    const selectTimer = setTimeout(() => {
      if ((isOwn && !hasActed) || !isInAnotherField(inputRef.current)) {
        inputRef.current?.select();
      }
    }, 100);

    return () => {
      clearTimeout(selectTimer);
      document.removeEventListener('pointerdown', noteAction, true);
      document.removeEventListener('keydown', noteAction, true);
    };
  }, [inputRef, ownQuestion, questionIndex]);

  return (
    <Stack
      spacing={2}
      direction="row"
      sx={{
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <ButtonIcon
        id="previous-question"
        name="previous-question"
        tooltip="Previous Question"
        props={{
          disabled: questionIndex <= 0,
          onClick: handlePreviousQuestion,
        }}
      >
        <ArrowBackIosIcon color="primary" />
      </ButtonIcon>

      <TextField
        inputRef={inputRef}
        sx={{ position: 'relative', maxWidth: '480px', marginRight: '8px' }}
        fullWidth={true}
        name=""
        margin="dense"
        variant="outlined"
        label={label}
        rows={2}
        multiline={true}
        placeholder="Type Here"
        value={answer ?? ''}
        size="small"
        disabled={!isInputEnabled}
        slotProps={{
          inputLabel: {
            shrink: true, // always put label above box even if empty
          },
          input: {
            readOnly: !isInputEnabled,
          },
          htmlInput: {
            'aria-describedby': hintId,
            'aria-label': question ? `${name}: ${question}` : name,
          },
        }}
        onChange={(event) => {
          handleAnswerChange(event.target.value);
        }}
        onFocus={() => {
          if (inputRef.current && answer) {
            inputRef.current.select();
          }
        }}
        onKeyDown={(event: React.KeyboardEvent<HTMLInputElement>) => {
          // The input method needs these keys to choose and confirm its text.
          if (isInputMethodKey(event.nativeEvent)) {
            // An Enter after the composition could add a line break, and the answer would be marked wrong.
            if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
              event.preventDefault();
            }
            return;
          }

          // handle key down when answer input is focused
          // user can press enter key to submit answer
          // if cursor is collapsed, user can navigate with arrow keys
          const input = document.activeElement as HTMLTextAreaElement;
          const { selectionStart, selectionEnd, value } = input;

          if (event.key === 'Enter') {
            event.stopPropagation();
            event.preventDefault();
            handleSubmitAnswer(answer);
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowRight') {
            if (
              questionIndex === numQuestions - 1 ||
              selectionStart !== selectionEnd
            ) {
              return;
            }
            if (selectionStart === 0 || selectionStart === value.length) {
              event.preventDefault();
              event.stopPropagation();
              handleNextQuestion();
            }
          } else if (event.key === 'ArrowUp' || event.key === 'ArrowLeft') {
            if (questionIndex === 0 || selectionStart !== selectionEnd) {
              return;
            }
            if (selectionStart === 0 || selectionStart === value.length) {
              event.preventDefault();
              event.stopPropagation();
              handlePreviousQuestion();
            }
          }
        }}
      />
      <ButtonIcon
        id="next-question"
        name="next-question"
        tooltip="Next Question"
        props={{
          disabled: questionIndex === numQuestions - 1,
          onClick: handleNextQuestion,
        }}
      >
        <ArrowForwardIosIcon color="primary" />
      </ButtonIcon>
    </Stack>
  );
}
export default QuestionInput;
