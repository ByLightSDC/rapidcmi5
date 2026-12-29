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
  isCtf: boolean;
  readOnly: boolean;
  newQuestionId: () => string;
  /** Runs a change of the form and saves it at once, as one step of Undo. */
  saveAtOnce: (change: () => void) => void;
  onAddToBank?: (question: QuizQuestion) => void;
  onSearchBank?: () => void;
}

/**
 * Writes the questions of a quiz or CTF in the slide, one at a time. The card
 * reads the questions from the form and keeps no copy of them, so it follows
 * Undo.
 */
export function QuizQuestionCard({
  formMethods,
  isCtf,
  readOnly,
  newQuestionId,
  saveAtOnce,
  onAddToBank,
  onSearchBank,
}: QuizQuestionCardProps) {
  const { control, getValues, setValue } = formMethods;
  const stored: unknown = useWatch({ control, name: 'questions' });
  const questions = toRows(stored).filter(isQuestion);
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
    // Undo can take away the field with the focus, or turn the button with the
    // focus off. The focus then moves to the number of the question, so that
    // the next key still reaches the slide.
    const element = focused.current;
    if (!element || (element.isConnected && !element.matches(':disabled'))) {
      return;
    }
    focused.current = null;
    // The browser takes the focus from a button that is off only later.
    if ([document.body, element].includes(document.activeElement ?? element)) {
      focusOn('question-number', 'add-question');
    }
  });

  // The player finds the answers and grades of an attempt by the place of the
  // question in the stored list. A row that is no question is not shown, but it
  // keeps its place, so that the questions behind it keep theirs.
  const readRows = () => toRows(getValues('questions'));
  // Adding or removing a question leaves out the empty rows, as older versions
  // do. Moving one keeps them, so that the other questions keep their places.
  const readFilledRows = () => readRows().filter(Boolean);
  const writeRows = (rows: unknown[]) =>
    setValue('questions', rows, { shouldDirty: true });

  const editQuestion = (
    change: (question: StoredQuestion) => StoredQuestion,
    isSavedAtOnce: boolean,
  ) => {
    const write = () => {
      const rows = readRows();
      const place = placesOf(rows)[shown];
      writeRows(
        rows.map((row, index) =>
          index === place && isQuestion(row)
            ? change(completeQuestion(row))
            : row,
        ),
      );
    };
    if (isSavedAtOnce) saveAtOnce(write);
    else write();
  };

  const open = (index: number, ...focus: string[]) => {
    flushSync(() => setCurrent(index));
    focusOn(...focus);
  };
  const questionField = (index: number) => `questions[${index}].question`;

  const addQuestion = () => {
    const rows = readFilledRows();
    const added = placesOf(rows).length;
    saveAtOnce(() => {
      writeRows([
        ...rows,
        { ...defaultQuestion, cmi5QuestionId: newQuestionId() },
      ]);
      setCurrent(added);
    });
    focusOn(questionField(added));
  };

  const removeQuestion = () => {
    saveAtOnce(() => {
      const rows = readFilledRows();
      const place = placesOf(rows)[shown];
      writeRows(rows.filter((_row, index) => index !== place));
      setCurrent(shown);
    });
    focusOn(questionField(shown), questionField(shown - 1), 'add-question');
  };

  const moveQuestion = (to: number) => {
    saveAtOnce(() => {
      const rows = [...readRows()];
      const places = placesOf(rows);
      rows.splice(places[to], 0, ...rows.splice(places[shown], 1));
      writeRows(rows);
      setCurrent(to);
    });
    if (to < shown) focusOn('move-earlier', 'move-later');
    else focusOn('move-later', 'move-earlier');
  };

  const closeRemoveAll = (isConfirmed: boolean) => {
    flushSync(() => setIsRemovingAll(false));
    if (isConfirmed) saveAtOnce(() => writeRows([]));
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
          A {isCtf ? 'CTF' : 'quiz'} can have at most {MAX_ENTRIES} questions.
        </FormHelperText>
      )}

      {question ? (
        <QuizQuestionFields
          key={shown}
          name={`questions[${shown}]`}
          question={question}
          isCtf={isCtf}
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

/** Returns the rows of the stored list, which can hold anything. */
const toRows = (stored: unknown): unknown[] =>
  Array.isArray(stored) ? stored : [];

/** Returns whether a stored row is a question. One without fields is not. */
const isQuestion = (row: unknown): row is StoredQuestion => isRecord(row);

/** Returns the places of the questions among the stored rows. */
const placesOf = (rows: unknown[]): number[] =>
  rows.flatMap((row, place) => (isQuestion(row) ? [place] : []));
