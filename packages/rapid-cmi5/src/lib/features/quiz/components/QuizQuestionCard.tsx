import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { UseFormReturn, useWatch } from 'react-hook-form';

/* MUI */
import {
  Box,
  Button,
  FormHelperText,
  ListItemText,
  Menu,
  MenuItem,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import DeleteIcon from '@mui/icons-material/Delete';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import SearchIcon from '@mui/icons-material/Search';

import { QuizQuestion } from '@rapid-cmi5/cmi5-build-common';
import {
  ButtonModalMinorUi,
  defaultQuestion,
  ModalDialog,
  SPECIFY_AT_LEAST_ONE_ERROR,
} from '@rapid-cmi5/ui';
import {
  CardButton,
  MAX_ENTRIES,
  QuizQuestionFields,
} from './QuizQuestionFields';
import { getQuestionProblems } from './quizQuestionProblems';
import {
  completeQuestion,
  isCompleteQuestion,
  isRecord,
  StoredQuestion,
} from './quizQuestionRules';

interface QuizQuestionCardProps {
  formMethods: UseFormReturn;
  readOnly: boolean;
  /** Runs a change of the form and saves it at once, as one step of Undo. */
  saveAtOnce: (change: () => void) => void;
  onAddToBank?: (question: QuizQuestion) => void;
  onSearchBank?: () => void;
}

/**
 * Writes the questions of a quiz in the slide, one at a time. The card reads
 * the questions from the form and keeps no copy of them, so it follows Undo.
 */
export function QuizQuestionCard({
  formMethods,
  readOnly,
  saveAtOnce,
  onAddToBank,
  onSearchBank,
}: QuizQuestionCardProps) {
  const { control, getValues, setValue } = formMethods;
  const stored: unknown = useWatch({ control, name: 'questions' });
  const questions = toQuestions(stored);
  const last = questions.length - 1;

  // The number stays when Undo or a removal makes the list shorter, so that
  // the same question is open again once the list is as long as before.
  const [current, setCurrent] = useState(0);
  const shown = Math.min(current, last);
  const question: StoredQuestion | undefined = questions[shown];
  const completed = completeQuestion(question ?? {});

  const [openMenu, setOpenMenu] = useState<{
    name: 'jump' | 'more';
    anchor: HTMLElement;
  }>();
  const [isRemovingAll, setIsRemovingAll] = useState(false);
  const card = useRef<HTMLDivElement>(null);

  /** Moves the focus to the control or field with the first name in the card. */
  const focusOn = (...names: string[]) => {
    for (const name of names) {
      const element = card.current?.querySelector<HTMLElement>(
        `[name="${name}"]:not(:disabled)`,
      );
      if (element) {
        element.focus();
        return;
      }
    }
  };

  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    // Undo can take away the field with the focus. The focus then moves to the
    // number of the question, so that the next key still reaches the slide.
    if (focused.current && !focused.current.isConnected) {
      focused.current = null;
      if (document.activeElement === document.body) {
        focusOn('question-number', 'add-question');
      }
    }
  });

  const readQuestions = () => toQuestions(getValues('questions'));
  const writeQuestions = (list: StoredQuestion[]) =>
    setValue('questions', list, { shouldDirty: true });

  const editQuestion = (
    change: (question: StoredQuestion) => StoredQuestion,
    isSavedAtOnce: boolean,
  ) => {
    const write = () =>
      writeQuestions(
        readQuestions().map((entry, index) =>
          index === shown ? change(completeQuestion(entry)) : entry,
        ),
      );
    if (isSavedAtOnce) saveAtOnce(write);
    else write();
  };

  const open = (index: number, ...focus: string[]) => {
    flushSync(() => setCurrent(index));
    focusOn(...focus);
  };
  const questionField = (index: number) => `questions[${index}].question`;

  const addQuestion = () => {
    const list = readQuestions();
    saveAtOnce(() => {
      writeQuestions([
        ...list,
        { ...defaultQuestion, cmi5QuestionId: `q${list.length + 1}` },
      ]);
      setCurrent(list.length);
    });
    focusOn(questionField(list.length));
  };

  const removeQuestion = () => {
    saveAtOnce(() => {
      writeQuestions(
        readQuestions().filter((_entry, index) => index !== shown),
      );
      setCurrent(shown);
    });
    focusOn(questionField(shown), questionField(shown - 1), 'add-question');
  };

  const moveQuestion = (to: number) => {
    saveAtOnce(() => {
      const list = [...readQuestions()];
      list.splice(to, 0, ...list.splice(shown, 1));
      writeQuestions(list);
      setCurrent(to);
    });
    if (to < shown) focusOn('move-earlier', 'move-later');
    else focusOn('move-later', 'move-earlier');
  };

  const closeRemoveAll = (isConfirmed: boolean) => {
    flushSync(() => setIsRemovingAll(false));
    if (isConfirmed) saveAtOnce(() => writeQuestions([]));
    focusOn('more-question-actions', 'add-question');
  };

  const isFull = questions.length >= MAX_ENTRIES;
  const position = `Question ${shown + 1} of ${questions.length}`;

  return (
    <Box
      ref={card}
      role="group"
      aria-label="Questions"
      onFocus={({ target }) => {
        focused.current = target;
      }}
      onBlur={() => {
        focused.current = null;
      }}
      sx={{
        border: 1,
        borderColor: 'divider',
        borderRadius: 1,
        padding: 1,
        width: '100%',
        minWidth: 0,
      }}
    >
      <Box
        sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}
      >
        {question && (
          <Box sx={{ display: 'flex', alignItems: 'center' }}>
            <CardButton
              label="Previous question"
              name="previous-question"
              disabled={shown === 0}
              onClick={() =>
                open(shown - 1, 'previous-question', 'next-question')
              }
            >
              <ChevronLeftIcon />
            </CardButton>
            <Button
              name="question-number"
              size="small"
              color="inherit"
              aria-haspopup="menu"
              aria-expanded={openMenu?.name === 'jump'}
              endIcon={<ArrowDropDownIcon />}
              onClick={({ currentTarget }) =>
                setOpenMenu({ name: 'jump', anchor: currentTarget })
              }
              sx={{ textTransform: 'none' }}
            >
              {position}
            </Button>
            <CardButton
              label="Next question"
              name="next-question"
              disabled={shown === last}
              onClick={() =>
                open(shown + 1, 'next-question', 'previous-question')
              }
            >
              <ChevronRightIcon />
            </CardButton>
          </Box>
        )}
        <Box role="status" sx={hiddenText}>
          {question ? position : 'No questions'}
        </Box>
        {!readOnly && (
          <>
            {question && (
              <Box sx={{ display: 'flex', alignItems: 'center' }}>
                <CardButton
                  label={`Move question ${shown + 1} earlier`}
                  name="move-earlier"
                  disabled={shown === 0}
                  onClick={() => moveQuestion(shown - 1)}
                >
                  <ArrowUpwardIcon fontSize="small" />
                </CardButton>
                <CardButton
                  label={`Move question ${shown + 1} later`}
                  name="move-later"
                  disabled={shown === last}
                  onClick={() => moveQuestion(shown + 1)}
                >
                  <ArrowDownwardIcon fontSize="small" />
                </CardButton>
                <CardButton
                  label={`Remove question ${shown + 1}`}
                  name="remove-question"
                  onClick={removeQuestion}
                >
                  <DeleteIcon fontSize="small" />
                </CardButton>
              </Box>
            )}
            <ButtonModalMinorUi
              id="add-question-button"
              name="add-question"
              size="small"
              disabled={isFull}
              onClick={addQuestion}
              startIcon={<AddIcon fontSize="small" />}
            >
              Add question
            </ButtonModalMinorUi>
            {onSearchBank && (
              <ButtonModalMinorUi
                id="search-question-bank-button"
                size="small"
                onClick={onSearchBank}
                startIcon={<SearchIcon fontSize="small" />}
              >
                Quiz Bank
              </ButtonModalMinorUi>
            )}
            {question && (
              <CardButton
                label="More question actions"
                name="more-question-actions"
                aria-haspopup="menu"
                aria-expanded={openMenu?.name === 'more'}
                onClick={({ currentTarget }) =>
                  setOpenMenu({ name: 'more', anchor: currentTarget })
                }
              >
                <MoreVertIcon fontSize="small" />
              </CardButton>
            )}
          </>
        )}
      </Box>
      {isFull && !readOnly && (
        <FormHelperText>
          A quiz can have at most {MAX_ENTRIES} questions.
        </FormHelperText>
      )}

      {question ? (
        <QuizQuestionFields
          key={shown}
          name={`questions[${shown}]`}
          question={question}
          readOnly={readOnly}
          editQuestion={editQuestion}
          focusOn={focusOn}
        />
      ) : (
        <>
          <Typography sx={{ marginTop: 1 }}>No questions yet</Typography>
          <FormHelperText error>{SPECIFY_AT_LEAST_ONE_ERROR}</FormHelperText>
        </>
      )}

      <Menu
        open={openMenu?.name === 'jump'}
        MenuListProps={{ 'aria-label': 'Questions' }}
        anchorEl={openMenu?.anchor}
        onClose={() => setOpenMenu(undefined)}
        transitionDuration={0}
      >
        {questions.map((entry, index) => (
          <MenuItem
            key={index}
            selected={index === shown}
            aria-current={index === shown}
            onClick={() => {
              flushSync(() => setOpenMenu(undefined));
              open(index, questionField(index), 'question-number');
            }}
          >
            <ListItemText
              primary={`${index + 1}. ${String(entry.question || 'No text yet')}`}
              secondary={
                Object.keys(getQuestionProblems(entry)).length > 0
                  ? 'Needs attention'
                  : undefined
              }
              primaryTypographyProps={{ noWrap: true }}
              secondaryTypographyProps={{ color: 'error' }}
              sx={{ maxWidth: '18rem' }}
            />
          </MenuItem>
        ))}
      </Menu>
      <Menu
        open={openMenu?.name === 'more'}
        MenuListProps={{ 'aria-label': 'More question actions' }}
        anchorEl={openMenu?.anchor}
        onClose={() => setOpenMenu(undefined)}
        transitionDuration={0}
      >
        {onAddToBank && question && (
          <MenuItem
            disabled={!isCompleteQuestion(completed)}
            onClick={() => {
              setOpenMenu(undefined);
              if (isCompleteQuestion(completed)) onAddToBank(completed);
            }}
          >
            <ListItemText
              primary="Add to Quiz Bank"
              secondary="Adding questions to the Quiz Bank allows you to reuse them in future quizzes, lessons, and courses."
              sx={{ maxWidth: '18rem', whiteSpace: 'normal' }}
            />
          </MenuItem>
        )}
        <MenuItem
          onClick={() => {
            setOpenMenu(undefined);
            setIsRemovingAll(true);
          }}
        >
          Remove all questions
        </MenuItem>
      </Menu>
      {isRemovingAll && (
        <ModalDialog
          testId="prompt-delete"
          buttons={['Cancel', 'Delete']}
          dialogProps={{
            open: true,
            onClose: () => closeRemoveAll(false),
          }}
          message="Delete all of the entries?"
          title="Delete All"
          handleAction={(buttonIndex: number) =>
            closeRemoveAll(buttonIndex === 1)
          }
          maxWidth="xs"
        />
      )}
    </Box>
  );
}

/** Text for screen readers only. */
const hiddenText = {
  position: 'absolute',
  width: '1px',
  height: '1px',
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
};

/** Returns the stored questions. An entry without fields is no question. */
const toQuestions = (stored: unknown): StoredQuestion[] =>
  Array.isArray(stored) ? stored.filter(isRecord) : [];
