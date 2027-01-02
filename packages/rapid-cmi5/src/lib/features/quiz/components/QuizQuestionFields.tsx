import { useId, useState } from 'react';

/* MUI */
import {
  Box,
  Checkbox,
  FormControlLabel,
  FormHelperText,
  MenuItem,
  Radio,
  TextField,
  Typography,
  Stack,
  TextFieldProps,
} from '@mui/material';

import {
  gradingOptions,
  QuestionResponse,
  responseOptions,
} from '@rapid-cmi5/cmi5-build-common';
import { Circle, CircleCheck, Plus, X } from 'lucide-react';
import {
  ActivityAnswer,
  ActivityText,
  ToolbarButton,
  ToolButton,
  controlSizes,
} from '@rapid-cmi5/ui';
import { visuallyHidden } from '@mui/utils';
import { toTitleCase } from '../../../shared/forms/formUtils';
import { getQuestionProblems } from './quizQuestionProblems';
import {
  completeQuestion,
  DEFAULT_MATCHING_QUESTION,
  fieldsOf,
  listOf,
  readTrueFalse,
  StoredOption,
  StoredPair,
  StoredQuestion,
} from './quizQuestionRules';

/** The most questions of a quiz, and options or pairs of a question. */
export const MAX_ENTRIES = 50;

export type EditQuestion = (
  change: (question: StoredQuestion) => StoredQuestion,
  isSavedAtOnce: boolean,
) => void;

const questionTypes = new Map<string, string>([
  [QuestionResponse.MultipleChoice, 'Multiple choice'],
  [QuestionResponse.SelectAll, 'Select all that apply'],
  [QuestionResponse.TrueFalse, 'True / false'],
  [QuestionResponse.FreeResponse, 'Free response'],
  [QuestionResponse.Number, 'Number'],
  [QuestionResponse.Matching, 'Matching'],
]);

/** Returns the text that a field shows for a stored value. */
const toText = (value: unknown): string =>
  value === undefined || typeof value === 'object' ? '' : String(value);

function CardField({
  name,
  value,
  ...props
}: TextFieldProps & { name: string }) {
  return (
    <TextField
      name={name}
      value={toText(value)}
      autoComplete="off"
      fullWidth
      margin="dense"
      size="small"
      spellCheck={false}
      slotProps={{
        inputLabel: { shrink: true },
        htmlInput: { 'data-testid': `field-${name}` },
      }}
      {...props}
    />
  );
}

/** A choice from a fixed list, which also shows a stored word it lacks. */
function CardSelect({
  choices,
  labels,
  value,
  onChoose,
  ...props
}: Omit<TextFieldProps, 'onChange'> & {
  name: string;
  choices: string[];
  labels?: ReadonlyMap<string, string>;
  onChoose: (choice: string) => void;
}) {
  const text = toText(value);
  return (
    <CardField
      select
      required
      fullWidth={false}
      value={text}
      sx={{ minWidth: 0, maxWidth: '100%', width: 'auto' }}
      onChange={(event) => onChoose(event.target.value)}
      {...props}
    >
      {(text === '' || choices.includes(text)
        ? choices
        : [text, ...choices]
      ).map((choice) => (
        <MenuItem key={choice} value={choice}>
          {choices.includes(choice)
            ? (labels?.get(choice) ?? toTitleCase(choice))
            : choice}
        </MenuItem>
      ))}
    </CardField>
  );
}

function CardList({
  title,
  error,
  children,
}: {
  title: string;
  error?: string;
  children: React.ReactNode;
}) {
  const errorId = useId();
  return (
    <Box
      component="fieldset"
      aria-describedby={error ? errorId : undefined}
      sx={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}
    >
      <Box component="legend" sx={visuallyHidden}>
        {title}
      </Box>
      {error && (
        <FormHelperText error id={errorId} role="alert">
          {error}
        </FormHelperText>
      )}
      {children}
    </Box>
  );
}

function AddEntryButton({
  count,
  entries,
  ...props
}: {
  children: string;
  count: number;
  disabled?: boolean;
  entries: string;
  name: string;
  onClick: () => void;
}) {
  const isFull = count >= MAX_ENTRIES;
  return (
    <>
      <ToolbarButton
        id={`${props.name}-button`}
        size="small"
        label={props.children}
        emphasized
        Icon={Plus}
        {...props}
        disabled={props.disabled || isFull}
      />
      {isFull && (
        <FormHelperText>
          A question can have at most {MAX_ENTRIES} {entries}.
        </FormHelperText>
      )}
    </>
  );
}

const rowStyle = { display: 'flex', alignItems: 'center', gap: 0.5 };
const isChoice = (type: unknown) =>
  type === QuestionResponse.MultipleChoice ||
  type === QuestionResponse.SelectAll;

interface QuestionSettingsProps {
  /** The place of the question in the form, such as questions[0]. */
  name: string;
  question: StoredQuestion;
  /** A CTF asks for text only, so its types are neither shown nor changed. */
  isCtf: boolean;
  readOnly: boolean;
  editQuestion: EditQuestion;
}

interface QuizQuestionFieldsProps extends QuestionSettingsProps {
  visitedPrompt: boolean;
  onPromptBlur: () => void;
  showAllErrors: boolean;
  deleteButton: React.ReactNode;
  focusOn: (...names: string[]) => void;
}

/** The text, type and answers of the question that the card shows. */
export function QuizQuestionFields(props: QuizQuestionFieldsProps) {
  const { name, question, isCtf, readOnly, editQuestion } = props;
  const { type, typeAttributes } = question;
  const problems = getQuestionProblems(question, isCtf);
  const isMatching = type === QuestionResponse.Matching;

  const editAttributes = changeAttributes(editQuestion);
  const chooseType = (choice: string) => {
    const newType = responseOptions.find((option) => option === choice);
    if (!newType) return;
    editQuestion((stored) => {
      const { typeAttributes: attributes } = stored;
      return completeQuestion({
        ...stored,
        type: newType,
        // A new question of this type starts with an answer.
        typeAttributes:
          newType === QuestionResponse.TrueFalse
            ? {
                ...fieldsOf(attributes),
                correctAnswer:
                  readTrueFalse(attributes?.correctAnswer) ?? 'True',
              }
            : attributes,
      });
    }, true);
  };

  const help =
    type === QuestionResponse.TrueFalse
      ? 'Mark the correct answer.'
      : isMatching
        ? 'Enter each option and its match.'
        : type === QuestionResponse.Number
          ? 'Enter the correct number.'
          : undefined;
  return (
    <Stack gap={2}>
      {(!isCtf || props.deleteButton) && (
        <Stack
          direction="row"
          alignItems="center"
          flexWrap="wrap"
          justifyContent="space-between"
          gap={1}
        >
          {!isCtf && (
            <CardSelect
              name={`${name}.type`}
              label="Question type"
              sx={{
                minWidth: 0,
                maxWidth: '100%',
                width: 'auto',
                flexDirection: 'row',
                alignItems: 'center',
                flexWrap: 'wrap',
                columnGap: 1.5,
                '& .MuiInputLabel-root': { margin: 0 },
                '& .MuiFormHelperText-root': { flexBasis: '100%' },
              }}
              value={type}
              choices={Array.from(questionTypes.keys())}
              labels={questionTypes}
              onChoose={chooseType}
              disabled={readOnly}
              error={Boolean(problems['type'])}
              helperText={problems['type']}
            />
          )}
          {props.deleteButton && (
            <Box sx={{ ml: 'auto' }}>{props.deleteButton}</Box>
          )}
        </Stack>
      )}
      <Stack gap={0.5}>
        <ActivityText
          name={`${name}.question`}
          label={isCtf ? 'Instructions' : 'Question'}
          variant={isCtf ? 'instructions' : 'question'}
          placeholder={isMatching ? DEFAULT_MATCHING_QUESTION : undefined}
          value={toText(question.question)}
          required
          disabled={readOnly}
          onBlur={props.onPromptBlur}
          message={problems['question']}
          deferMessage={!props.visitedPrompt && !props.showAllErrors}
          onChange={(value) =>
            editQuestion((stored) => ({ ...stored, question: value }), false)
          }
        />
        {help && typeAttributes?.grading !== 'none' && (
          <Typography variant="body2" color="text.secondary">
            {help}
          </Typography>
        )}
      </Stack>
      {isChoice(type) ? (
        <QuestionOptions {...props} problems={problems} />
      ) : isMatching ? (
        <QuestionPairs {...props} error={problems['typeAttributes.matching']} />
      ) : type === QuestionResponse.TrueFalse ? (
        <CardList
          title="Correct Answer *"
          error={problems['typeAttributes.correctAnswer']}
        >
          {(['True', 'False'] as const).map((answer) => (
            <ActivityAnswer
              key={answer}
              correct={readTrueFalse(typeAttributes?.correctAnswer) === answer}
            >
              <FormControlLabel
                sx={{ m: 0, flex: 1 }}
                label={answer}
                disabled={readOnly}
                control={
                  // Each circle has a name of its own, so that an arrow key does
                  // not choose another answer.
                  <Radio
                    name={`${name}.typeAttributes.correctAnswer.${answer}`}
                    checked={
                      readTrueFalse(typeAttributes?.correctAnswer) === answer
                    }
                    onChange={() =>
                      editAttributes({ correctAnswer: answer }, true)
                    }
                  />
                }
              />
              {readTrueFalse(typeAttributes?.correctAnswer) === answer && (
                <Typography variant="caption" color="var(--rc-success)">
                  Correct
                </Typography>
              )}
            </ActivityAnswer>
          ))}
        </CardList>
      ) : (
        <CardField
          name={`${name}.typeAttributes.correctAnswer`}
          label={isCtf ? 'Accepted flag' : 'Answer'}
          placeholder={isCtf ? 'Accepted flag' : 'Answer'}
          value={typeAttributes?.correctAnswer}
          error={Boolean(problems['typeAttributes.correctAnswer'])}
          helperText={problems['typeAttributes.correctAnswer']}
          multiline
          disabled={readOnly}
          onChange={({ target }) =>
            editAttributes({ correctAnswer: target.value }, false)
          }
        />
      )}
    </Stack>
  );
}

type Attributes = NonNullable<StoredQuestion['typeAttributes']>;

function QuestionOptions({
  name,
  question: { type, typeAttributes },
  problems,
  showAllErrors,
  readOnly,
  editQuestion,
  focusOn,
}: QuizQuestionFieldsProps & { problems: Record<string, string> }) {
  const list = `${name}.typeAttributes.options`;
  const options = listOf(typeAttributes?.options);
  const [visited, setVisited] = useState<number[]>([]);
  const [leftMark, setLeftMark] = useState(false);
  const showListError =
    showAllErrors || (options.length > 0 && (leftMark || visited.length > 0));
  const listError = showListError
    ? problems['typeAttributes.options']
    : undefined;
  const isSingle = type === QuestionResponse.MultipleChoice;
  const textProblem = (index: number) =>
    problems[`typeAttributes.options[${index}].text`] ??
    problems[`typeAttributes.options[${index}]`];

  const editOptions = (
    change: (options: (StoredOption | null)[]) => (StoredOption | null)[],
    isSavedAtOnce: boolean,
  ) =>
    editQuestion(
      (stored) => ({
        ...stored,
        typeAttributes: {
          ...fieldsOf(stored.typeAttributes),
          options: change(listOf(stored.typeAttributes?.options)),
        },
      }),
      isSavedAtOnce,
    );

  const markOption = (marked: number, correct: boolean) =>
    editOptions(
      (stored) =>
        stored.map((option, index) => {
          if (index === marked) return { ...fieldsOf(option), correct };
          // A multiple choice has one answer, so a new mark takes the others.
          return isSingle && correct && !Array.isArray(option)
            ? { ...option, correct: false }
            : option;
        }),
      true,
    );

  return (
    <CardList title="Options *" error={listError}>
      {!listError &&
        (!options.length || typeAttributes?.grading !== 'none') && (
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
            {!options.length
              ? 'Add an option to get started.'
              : isSingle
                ? 'Mark one correct answer.'
                : 'Mark every correct answer.'}
          </Typography>
        )}
      {options.map((option, index) => (
        <ActivityAnswer key={index} correct={Boolean(option?.correct)}>
          <Checkbox
            name={`${list}[${index}].correct`}
            inputProps={{ 'aria-label': `Option ${index + 1} is correct` }}
            checked={Boolean(option?.correct)}
            disabled={readOnly}
            onBlur={() => setLeftMark(true)}
            onChange={(_event, correct) => markOption(index, correct)}
            {...(isSingle && {
              icon: <Circle size={controlSizes.icon} />,
              checkedIcon: <CircleCheck size={controlSizes.icon} />,
            })}
          />
          <ActivityText
            variant="option"
            name={`${list}[${index}].text`}
            label={`Option ${index + 1}`}
            placeholder="Enter option"
            value={toText(option?.text)}
            required
            disabled={readOnly}
            onBlur={() =>
              setVisited((rows) =>
                rows.includes(index) ? rows : [...rows, index],
              )
            }
            message={
              showAllErrors || visited.includes(index)
                ? textProblem(index)
                : undefined
            }
            onChange={(value) =>
              editOptions(
                (stored) =>
                  stored.map((entry, place) =>
                    place === index
                      ? { ...fieldsOf(entry), text: value }
                      : entry,
                  ),
                false,
              )
            }
          />
          {option?.correct && (
            <Typography
              variant="caption"
              color="var(--rc-success)"
              fontWeight="medium"
            >
              Correct
            </Typography>
          )}
          {!readOnly && (
            <ToolButton
              compact
              Icon={X}
              label={`Remove option ${index + 1}`}
              name={`remove-option-${index + 1}`}
              onClick={() => {
                setVisited((rows) =>
                  rows
                    .filter((row) => row !== index)
                    .map((row) => (row > index ? row - 1 : row)),
                );
                if (options.length === 1) setLeftMark(false);
                editOptions(
                  (stored) => stored.filter((_entry, place) => place !== index),
                  true,
                );
                focusOn(
                  `${list}[${index}].text`,
                  `${list}[${index - 1}].text`,
                  'add-option',
                );
              }}
            />
          )}
        </ActivityAnswer>
      ))}
      {!readOnly && (
        <AddEntryButton
          name="add-option"
          count={options.length}
          entries="options"
          disabled={options.some((_option, index) => textProblem(index))}
          onClick={() => {
            editOptions(
              (stored) => [...stored, { text: '', correct: false }],
              true,
            );
            focusOn(`${list}[${options.length}].text`);
          }}
        >
          Add option
        </AddEntryButton>
      )}
    </CardList>
  );
}

const pairFields = [
  { field: 'option', label: 'Option', placeholder: 'Enter Option' },
  { field: 'response', label: 'Match', placeholder: 'Enter Correct Match' },
] as const;

function QuestionPairs({
  error,
  name,
  question: { typeAttributes },
  readOnly,
  editQuestion,
  focusOn,
}: QuizQuestionFieldsProps & { error?: string }) {
  const list = `${name}.typeAttributes.matching`;
  const pairs = listOf(typeAttributes?.matching);

  const editPairs = (
    change: (pairs: (StoredPair | null)[]) => (StoredPair | null)[],
    isSavedAtOnce: boolean,
  ) =>
    editQuestion(
      (stored) => ({
        ...stored,
        typeAttributes: {
          ...fieldsOf(stored.typeAttributes),
          matching: change(listOf(stored.typeAttributes?.matching)),
        },
      }),
      isSavedAtOnce,
    );

  return (
    <CardList title="Matches *" error={error}>
      {pairs.map((pair, index) => (
        <Box key={index} sx={rowStyle}>
          <Box
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              flexGrow: 1,
              columnGap: 1,
            }}
          >
            {pairFields.map(({ field, label, placeholder }) => (
              <CardField
                key={field}
                name={`${list}[${index}].${field}`}
                label={`${label} ${index + 1}`}
                placeholder={placeholder}
                value={pair?.[field]}
                multiline
                required
                disabled={readOnly}
                sx={{ flex: '1 1 9rem', width: 'auto' }}
                onChange={({ target }) =>
                  editPairs(
                    (stored) =>
                      stored.map((entry, place) =>
                        place === index
                          ? { ...fieldsOf(entry), [field]: target.value }
                          : entry,
                      ),
                    false,
                  )
                }
              />
            ))}
          </Box>
          {!readOnly && (
            <ToolButton
              compact
              Icon={X}
              label={`Remove pair ${index + 1}`}
              name={`remove-pair-${index + 1}`}
              onClick={() => {
                editPairs(
                  (stored) => stored.filter((_entry, place) => place !== index),
                  true,
                );
                focusOn(
                  `${list}[${index}].option`,
                  `${list}[${index - 1}].option`,
                  'add-pair',
                );
              }}
            />
          )}
        </Box>
      ))}
      {!readOnly && (
        <AddEntryButton
          name="add-pair"
          count={pairs.length}
          entries="pairs"
          onClick={() => {
            editPairs(
              (stored) => [...stored, { option: '', response: '' }],
              true,
            );
            focusOn(`${list}[${pairs.length}].option`);
          }}
        >
          Add pair
        </AddEntryButton>
      )}
    </CardList>
  );
}

const changeAttributes =
  (editQuestion: EditQuestion) =>
  (change: Attributes, isSavedAtOnce: boolean) =>
    editQuestion(
      (stored) => ({
        ...stored,
        typeAttributes: { ...fieldsOf(stored.typeAttributes), ...change },
      }),
      isSavedAtOnce,
    );

export function QuestionSettings({
  gradingProblem,
  name,
  question,
  isCtf,
  readOnly,
  editQuestion,
}: QuestionSettingsProps & { gradingProblem?: string }) {
  const { type, typeAttributes } = question;
  const isMatching = type === QuestionResponse.Matching;
  const editAttributes = changeAttributes(editQuestion);
  const chooseGrading = (choice: string) => {
    const grading = gradingOptions.find((option) => option === choice);
    if (grading) editAttributes({ grading }, true);
  };

  return (
    <Stack direction="row" gap={2} flexWrap="wrap" alignItems="center">
      <CardSelect
        name={`${name}.typeAttributes.grading`}
        label="Response Type"
        value={typeAttributes?.grading}
        choices={gradingOptions}
        onChoose={chooseGrading}
        disabled={readOnly || isCtf || isMatching}
        error={Boolean(gradingProblem)}
        helperText={gradingProblem}
      />
      {isChoice(type) && (
        <FormControlLabel
          label="Shuffle Answer Order"
          sx={{ marginLeft: 0 }}
          disabled={readOnly}
          control={
            <Checkbox
              name={`${name}.typeAttributes.shuffleAnswers`}
              checked={Boolean(typeAttributes?.shuffleAnswers)}
              onChange={(_event, shuffleAnswers) =>
                editAttributes({ shuffleAnswers }, true)
              }
            />
          }
        />
      )}
    </Stack>
  );
}
