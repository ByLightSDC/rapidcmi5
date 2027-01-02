import { useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { UseFormReturn, useWatch } from 'react-hook-form';

/* MUI */
import {
  Box,
  Stack,
  FormHelperText,
  ListItemText,
  Menu,
  MenuItem,
  Typography,
  useTheme,
  useMediaQuery,
} from '@mui/material';

import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  ListChecks,
  ShieldCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  acceptsEveryAnswer,
  QuizQuestion,
} from '@rapid-cmi5/cmi5-build-common';
import {
  ActivityBody,
  ActivityCard,
  ActivityHeader,
  ActivityTitle,
  controlSizes,
  ToolButton,
  ToolbarButton,
  defaultQuestion,
  ModalDialog,
} from '@rapid-cmi5/ui';
import { visuallyHidden } from '@mui/utils';
import {
  MAX_ENTRIES,
  QuizQuestionFields,
  QuestionSettings,
} from './QuizQuestionFields';
import { getQuestionProblems } from './quizQuestionProblems';
import {
  completeQuestion,
  isCompleteQuestion,
  isRecord,
  StoredQuestion,
} from './quizQuestionRules';

interface QuizQuestionCardProps {
  settings: React.ReactNode;
  settingsError: boolean;
  showAllErrors?: boolean;
  tools?: React.ReactNode;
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
  settings,
  settingsError,
  showAllErrors = false,
  tools,
  formMethods,
  isCtf,
  readOnly,
  newQuestionId,
  saveAtOnce,
  onAddToBank,
  onSearchBank,
}: QuizQuestionCardProps) {
  const { control, getValues, setValue } = formMethods;
  const score = useWatch({ control, name: 'passingScore' });
  const stored: unknown = useWatch({ control, name: 'questions' });
  const questions = toRows(stored).filter(isQuestion);
  const last = questions.length - 1;

  // The number stays when Undo or a removal makes the list shorter, so that
  // the same question is open again once the list is as long as before.
  const [current, setCurrent] = useState(0);
  const shown = Math.min(current, last);
  const question: StoredQuestion | undefined = questions[shown];
  const questionKey = question?.cmi5QuestionId ?? shown;
  const [visitedPrompts, setVisitedPrompts] = useState(
    new Set<string | number>(),
  );
  const completed = completeQuestion(question ?? {});

  const [openMenu, setOpenMenu] = useState<{
    name: 'jump' | 'more';
    anchor: HTMLElement;
  }>();
  const [isRemovingAll, setIsRemovingAll] = useState(false);
  const card = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = card.current;
    const show = (event: Event) => {
      if (!(event instanceof CustomEvent)) return;
      const index = event.detail;
      if (Number.isInteger(index) && index >= 0 && index <= last)
        flushSync(() => setCurrent(index));
    };
    element?.addEventListener('show-question', show);
    return () => element?.removeEventListener('show-question', show);
  }, [last]);

  /** Moves the focus to the control or field with the first name in the card. */
  const focusOn = (...names: string[]) => {
    for (const name of names) {
      const element = card.current?.querySelector<HTMLElement>(
        `[name="${name}"]:not(:disabled)`,
      );
      if (element && !element.closest('[hidden]')) {
        element.focus();
        return;
      }
    }
  };

  const focused = useRef<Element | null>(null);
  useLayoutEffect(() => {
    // Undo can remove, hide or disable the focused control. Keep focus in the
    // card so the next keyboard command still reaches the slide.
    const element = focused.current;
    if (
      !element ||
      (element.isConnected &&
        !element.matches(':disabled') &&
        !element.closest('[hidden]'))
    ) {
      return;
    }
    focused.current = null;
    // The browser takes the focus from a button that is off only later.
    if ([document.body, element].includes(document.activeElement ?? element)) {
      focusOn('question-number', 'add-question', 'activity-settings');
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
    const id = newQuestionId();
    saveAtOnce(() => {
      writeRows([...rows, { ...defaultQuestion, cmi5QuestionId: id }]);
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

  const compact = useMediaQuery(useTheme().breakpoints.down('md'), {
    noSsr: true,
  });
  const isFull = questions.length >= MAX_ENTRIES;
  const position = `Question ${shown + 1} of ${questions.length}`;

  const gradingProblem =
    question && getQuestionProblems(question)['typeAttributes.grading'];
  const singleFlag = isCtf && questions.length === 1;
  const deleteButton = !readOnly && (
    <ToolbarButton
      Icon={Trash2}
      size="small"
      color="inherit"
      label={`Delete question ${shown + 1}`}
      name="remove-question"
      onClick={removeQuestion}
    >
      Delete question
    </ToolbarButton>
  );
  const actions = (
    <>
      {question && (
        <ToolbarButton
          Icon={ListChecks}
          label={position}
          name="question-number"
          size="small"
          aria-haspopup="menu"
          aria-expanded={openMenu?.name === 'jump'}
          onClick={({ currentTarget }) =>
            setOpenMenu({ name: 'jump', anchor: currentTarget })
          }
        >
          {position} <ChevronDown size={controlSizes.smallIcon} />
        </ToolbarButton>
      )}
      {!readOnly && (
        <>
          <ToolbarButton
            label="Add question"
            Icon={Plus}
            variant="outlined"
            id="add-question-button"
            name="add-question"
            size="small"
            disabled={isFull}
            onClick={addQuestion}
          />
          {onSearchBank && (
            <ToolbarButton
              label="Question bank"
              Icon={Bookmark}
              id="search-question-bank-button"
              size="small"
              onClick={onSearchBank}
            />
          )}
          {question && (
            <ToolButton
              compact
              Icon={Ellipsis}
              label="More question actions"
              name="more-question-actions"
              aria-haspopup="menu"
              aria-expanded={openMenu?.name === 'more'}
              onClick={({ currentTarget }) =>
                setOpenMenu({ name: 'more', anchor: currentTarget })
              }
            />
          )}
        </>
      )}
    </>
  );
  const navigation = question && (
    <Stack
      direction="row"
      alignItems="center"
      justifyContent="space-between"
      flexWrap="wrap"
      gap={1}
    >
      <ToolbarButton
        size="small"
        iconOnly={compact}
        emphasized
        Icon={ChevronLeft}
        label="Previous question"
        name="previous-question"
        disabled={shown === 0}
        onClick={() => open(shown - 1, 'previous-question', 'next-question')}
      />
      {!readOnly && (
        <Stack direction="row">
          <ToolButton
            compact
            Icon={ArrowUp}
            label={`Move question ${shown + 1} earlier`}
            name="move-earlier"
            disabled={shown === 0}
            onClick={() => moveQuestion(shown - 1)}
          />
          <ToolButton
            compact
            Icon={ArrowDown}
            label={`Move question ${shown + 1} later`}
            name="move-later"
            disabled={shown === last}
            onClick={() => moveQuestion(shown + 1)}
          />
        </Stack>
      )}
      <ToolbarButton
        variant="outlined"
        size="small"
        iconEnd
        iconOnly={compact}
        Icon={ChevronRight}
        label="Next question"
        name="next-question"
        disabled={shown === last}
        onClick={() => open(shown + 1, 'next-question', 'previous-question')}
      />
    </Stack>
  );
  return (
    <Box
      ref={card}
      data-question-card={questions.length}
      role="group"
      aria-label="Questions"
      onFocus={({ target }) => {
        focused.current = target;
      }}
      onBlur={() => {
        focused.current = null;
      }}
      sx={{ minWidth: 0 }}
    >
      <Box role="status" sx={visuallyHidden}>
        {question ? position : 'No questions'}
      </Box>
      {!isCtf && (
        <Box sx={{ mb: 2, mt: 0.5 }}>
          <ActivityTitle control={control} readOnly={readOnly} />
        </Box>
      )}
      <ActivityCard>
        <ActivityHeader
          label={isCtf ? 'CTF settings' : 'Quiz settings'}
          kind={isCtf ? 'Capture the flag' : undefined}
          Icon={isCtf ? ShieldCheck : ListChecks}
          actions={singleFlag ? undefined : actions}
          summary={
            !singleFlag &&
            typeof score === 'number' &&
            !settingsError &&
            !acceptsEveryAnswer(questions)
              ? score + '% to pass'
              : undefined
          }
          tools={tools}
          hasError={settingsError}
          closedNotice={
            gradingProblem && (
              <FormHelperText
                error
                role="alert"
                sx={{ mx: { xs: 'var(--rc-row)', sm: 'var(--rc-page-pad)' } }}
              >
                <strong>Response type</strong>
                <br />
                {gradingProblem}
              </FormHelperText>
            )
          }
        >
          {singleFlag && (
            <Stack direction="row" flexWrap="wrap" alignItems="center" gap={1}>
              {actions}
              {deleteButton}
            </Stack>
          )}
          {settings}
          {question && (
            <QuestionSettings
              gradingProblem={gradingProblem}
              name={`questions[${shown}]`}
              question={question}
              isCtf={isCtf}
              readOnly={readOnly}
              editQuestion={editQuestion}
            />
          )}
        </ActivityHeader>
        <ActivityBody sx={singleFlag ? { pt: 1, gap: 1 } : undefined}>
          {isCtf && (
            <ActivityTitle
              defaultTitle="Capture The Flag"
              control={control}
              readOnly={readOnly}
            />
          )}
          {isFull && !readOnly && (
            <FormHelperText>
              A {isCtf ? 'CTF' : 'quiz'} can have at most {MAX_ENTRIES}{' '}
              questions.
            </FormHelperText>
          )}

          {question ? (
            <QuizQuestionFields
              key={questionKey}
              visitedPrompt={visitedPrompts.has(questionKey)}
              onPromptBlur={() =>
                setVisitedPrompts((visited) =>
                  visited.has(questionKey)
                    ? visited
                    : new Set(visited).add(questionKey),
                )
              }
              showAllErrors={showAllErrors}
              deleteButton={!singleFlag && deleteButton}
              name={`questions[${shown}]`}
              question={question}
              isCtf={isCtf}
              readOnly={readOnly}
              editQuestion={editQuestion}
              focusOn={focusOn}
            />
          ) : (
            <>
              <Typography variant="subtitle1" sx={{ mt: 2 }}>
                No questions yet
              </Typography>
              {showAllErrors ? (
                <FormHelperText error role="alert">
                  Add a question.
                </FormHelperText>
              ) : (
                !readOnly && (
                  <Typography variant="body2">
                    {isCtf
                      ? 'Add a question and its accepted flag.'
                      : 'Add a question to get started.'}
                  </Typography>
                )
              )}
            </>
          )}

          {!singleFlag && navigation}
        </ActivityBody>
      </ActivityCard>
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
              sx={{ maxWidth: '18rem', textTransform: 'none' }}
            />
          </MenuItem>
        ))}
        {!readOnly &&
          last > 0 &&
          (['earlier', 'later'] as const).map((direction) => {
            const destination = shown + (direction === 'earlier' ? -1 : 1);
            return (
              <MenuItem
                key={direction}
                disabled={destination < 0 || destination > last}
                onClick={() => {
                  flushSync(() => setOpenMenu(undefined));
                  moveQuestion(destination);
                }}
              >{`Move question ${shown + 1} ${direction}`}</MenuItem>
            );
          })}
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
              primary="Add to question bank"
              secondary="Reuse this question in other quizzes, lessons and courses."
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
          message="This removes every question from this activity."
          title="Delete all questions?"
          handleAction={(buttonIndex: number) =>
            closeRemoveAll(buttonIndex === 1)
          }
          maxWidth="xs"
        />
      )}
    </Box>
  );
}

/** Returns the rows of the stored list, which can hold anything. */
const toRows = (stored: unknown): unknown[] =>
  Array.isArray(stored) ? stored : [];

/** Returns whether a stored row is a question. One without fields is not. */
const isQuestion = (row: unknown): row is StoredQuestion => isRecord(row);

/** Returns the places of the questions among the stored rows. */
const placesOf = (rows: unknown[]): number[] =>
  rows.flatMap((row, place) => (isQuestion(row) ? [place] : []));
