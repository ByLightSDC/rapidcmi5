import { AnswerType, CTFDisplay } from '@rapid-cmi5/cmi5-build-common';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { TextField } from '@mui/material';

/* Icons */
import ArrowBackIosIcon from '@mui/icons-material/ArrowBackIos';
import ArrowForwardIosIcon from '@mui/icons-material/ArrowForwardIos';

import { getCurrentQuestion, getCTFGrades as getGrades } from './ctfReducer';

import { Stack } from '@mui/material';
import { ButtonIcon } from '../../utility/buttons';
import { isInputMethodKey } from '../../utility/keyboard';
import { useSignalEffect } from '@preact/signals-react';
import {
  addAnswer,
  isAnswerInputEnabled$,
  mayTakeFocus,
  shouldCheckAnswer$,
} from './vars';

/**
 * QuestionInput
 * @param param0
 * @returns
 */
export function QuestionInput({
  answer = '',
  display,
  hintId,
  id,
  handleNextQuestion,
  handlePreviousQuestion,
  handleAnswerChange,
  handleSubmitAnswer,
  numQuestions = -1,
}: {
  answer?: AnswerType;
  handleNextQuestion: () => void;
  handlePreviousQuestion: () => void;
  handleAnswerChange: (input: AnswerType) => void;
  handleSubmitAnswer: (input: AnswerType) => void;
  display?: CTFDisplay;
  hintId: string;
  id: string;
  numQuestions: number;
}) {
  const [isInputEnabled, setIsInputEnabled] = useState(false);
  const currentGrades = useSelector(getGrades);
  const questionIndex = useSelector(getCurrentQuestion);
  const inputRef = useRef<HTMLInputElement>(null);

  /**
   * Update grades
   */
  const updateGrades = useCallback(() => {
    let grade: undefined | 0 | 1 = undefined;
    if (Object.prototype.hasOwnProperty.call(currentGrades, questionIndex)) {
      grade = currentGrades[questionIndex];
      setIsInputEnabled(grade !== 1); //dont let them write over correct
      isAnswerInputEnabled$.value = grade !== 1;
    } else {
      setIsInputEnabled(true);
      isAnswerInputEnabled$.value = true;
    }
  }, [currentGrades, questionIndex]);

  /**
   * UE update grade
   */
  useEffect(() => {
    updateGrades();
  }, [updateGrades]);

  /**
   * Only an answer that is on the page can take the focus.
   */
  useEffect(() => addAnswer(id), [id]);

  /**
   * Select the answer when the active question changes.
   */
  useEffect(() => {
    const selectTimer = setTimeout(() => {
      if (inputRef.current && mayTakeFocus(id)) {
        inputRef.current.select();
      }
    }, 100);

    return () => clearTimeout(selectTimer);
  }, [id, questionIndex]);

  /**
   * Listen for check answer/enter button clicked
   */
  useSignalEffect(() => {
    if (shouldCheckAnswer$.value) {
      handleSubmitAnswer(answer);
      shouldCheckAnswer$.value = false;
    }
  });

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
        aria-describedby={hintId}
        inputRef={inputRef}
        sx={{ position: 'relative', maxWidth: '480px', marginRight: '8px' }}
        fullWidth={true}
        id={id}
        name=""
        margin="dense"
        variant="outlined"
        label={
          display?.shouldNumberQuestions
            ? `Answer #${questionIndex + 1} `
            : 'Answer'
        }
        rows={2}
        multiline={true}
        placeholder="Type Here"
        value={answer ?? ''}
        size="small"
        disabled={!isInputEnabled}
        slotProps={{
          inputLabel: { shrink: true }, // always put label above box even if empty
          input: {
            readOnly: !isInputEnabled,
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
