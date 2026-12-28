import { useId } from 'react';

/* MUI */
import {
  Box,
  Checkbox,
  FormControlLabel,
  FormHelperText,
  IconButton,
  IconButtonProps,
  MenuItem,
  Radio,
  TextField,
  TextFieldProps,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import RadioButtonCheckedIcon from '@mui/icons-material/RadioButtonChecked';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';

import {
  gradingOptions,
  QuestionResponse,
  responseOptions,
} from '@rapid-cmi5/cmi5-build-common';
import { ButtonModalMinorUi } from '@rapid-cmi5/ui';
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

/** An icon button with the same name for the mouse and for screen readers. */
export function CardButton({
  label,
  ...props
}: IconButtonProps & { label: string; name: string }) {
  return (
    <IconButton size="small" aria-label={label} title={label} {...props} />
  );
}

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
  value,
  onChoose,
  ...props
}: Omit<TextFieldProps, 'onChange'> & {
  name: string;
  choices: string[];
  onChoose: (choice: string) => void;
}) {
  const text = toText(value);
  return (
    <CardField
      select
      required
      fullWidth={false}
      value={text}
      sx={{ minWidth: '9rem', flex: '1 1 9rem', maxWidth: '14rem' }}
      onChange={(event) => onChoose(event.target.value)}
      {...props}
    >
      {(text === '' || choices.includes(text)
        ? choices
        : [text, ...choices]
      ).map((choice) => (
        <MenuItem key={choice} value={choice}>
          {choices.includes(choice) ? toTitleCase(choice) : choice}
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
      sx={{ border: 0, margin: 0, marginTop: 1, padding: 0, minWidth: 0 }}
    >
      <Box component="legend" sx={{ typography: 'body2', padding: 0 }}>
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
      <ButtonModalMinorUi
        id={`${props.name}-button`}
        size="small"
        startIcon={<AddIcon fontSize="small" />}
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

interface QuizQuestionFieldsProps {
  /** The place of the question in the form, such as questions[0]. */
  name: string;
  question: StoredQuestion;
  /** A CTF asks for text only, so its types are neither shown nor changed. */
  isCtf: boolean;
  readOnly: boolean;
  editQuestion: EditQuestion;
  focusOn: (...names: string[]) => void;
}

/** The text, type and answers of the question that the card shows. */
export function QuizQuestionFields(props: QuizQuestionFieldsProps) {
  const { name, question, isCtf, readOnly, editQuestion } = props;
  const { type, typeAttributes } = question;
  const problems = getQuestionProblems(question);
  const isMatching = type === QuestionResponse.Matching;

  const editAttributes = (change: Attributes, isSavedAtOnce: boolean) =>
    editQuestion(
      (stored) => ({
        ...stored,
        typeAttributes: { ...fieldsOf(stored.typeAttributes), ...change },
      }),
      isSavedAtOnce,
    );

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

  const chooseGrading = (choice: string) => {
    const grading = gradingOptions.find((option) => option === choice);
    if (grading) editAttributes({ grading }, true);
  };

  return (
    <Box sx={{ marginTop: 1 }}>
      <Box
        sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'start', gap: 1 }}
      >
        {!isCtf && (
          <CardSelect
            name={`${name}.type`}
            label="Question Type"
            value={type}
            choices={responseOptions}
            onChoose={chooseType}
            disabled={readOnly}
            error={Boolean(problems['type'])}
            helperText={problems['type']}
          />
        )}
        <CardSelect
          name={`${name}.typeAttributes.grading`}
          label="Response Type"
          value={typeAttributes?.grading}
          choices={gradingOptions}
          onChoose={chooseGrading}
          disabled={readOnly || isCtf || isMatching}
          error={Boolean(problems['typeAttributes.grading'])}
          helperText={problems['typeAttributes.grading']}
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
      </Box>
      <CardField
        name={`${name}.question`}
        label="Question"
        placeholder={isMatching ? DEFAULT_MATCHING_QUESTION : 'Question'}
        value={question.question}
        multiline
        required
        disabled={readOnly}
        error={Boolean(problems['question'])}
        helperText={problems['question']}
        onChange={({ target }) =>
          editQuestion(
            (stored) => ({ ...stored, question: target.value }),
            false,
          )
        }
      />
      {isChoice(type) ? (
        <QuestionOptions {...props} problems={problems} />
      ) : isMatching ? (
        <QuestionPairs {...props} />
      ) : type === QuestionResponse.TrueFalse ? (
        <CardList
          title="Correct Answer *"
          error={problems['typeAttributes.correctAnswer']}
        >
          {(['True', 'False'] as const).map((answer) => (
            <FormControlLabel
              key={answer}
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
          ))}
        </CardList>
      ) : (
        <CardField
          name={`${name}.typeAttributes.correctAnswer`}
          label="Answer"
          placeholder="Answer"
          value={typeAttributes?.correctAnswer}
          multiline
          disabled={readOnly}
          onChange={({ target }) =>
            editAttributes({ correctAnswer: target.value }, false)
          }
        />
      )}
    </Box>
  );
}

type Attributes = NonNullable<StoredQuestion['typeAttributes']>;

function QuestionOptions({
  name,
  question: { type, typeAttributes },
  problems,
  readOnly,
  editQuestion,
  focusOn,
}: QuizQuestionFieldsProps & { problems: Record<string, string> }) {
  const list = `${name}.typeAttributes.options`;
  const options = listOf(typeAttributes?.options);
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
    <CardList title="Options *" error={problems['typeAttributes.options']}>
      {options.map((option, index) => (
        <Box key={index} sx={{ ...rowStyle, flexWrap: 'wrap' }}>
          <Checkbox
            name={`${list}[${index}].correct`}
            inputProps={{ 'aria-label': `Option ${index + 1} is correct` }}
            checked={Boolean(option?.correct)}
            disabled={readOnly}
            onChange={(_event, correct) => markOption(index, correct)}
            {...(isSingle && {
              icon: <RadioButtonUncheckedIcon />,
              checkedIcon: <RadioButtonCheckedIcon />,
            })}
          />
          {/* On a narrow screen the text goes below its circle. */}
          <Box sx={{ ...rowStyle, flex: '1 1 12rem', minWidth: 0 }}>
            <CardField
              name={`${list}[${index}].text`}
              label={`Option ${index + 1}`}
              placeholder="Enter Option"
              value={option?.text}
              multiline
              required
              disabled={readOnly}
              error={Boolean(textProblem(index))}
              helperText={textProblem(index)}
              onChange={({ target }) =>
                editOptions(
                  (stored) =>
                    stored.map((entry, place) =>
                      place === index
                        ? { ...fieldsOf(entry), text: target.value }
                        : entry,
                    ),
                  false,
                )
              }
            />
            {!readOnly && (
              <CardButton
                label={`Remove option ${index + 1}`}
                name={`remove-option-${index + 1}`}
                onClick={() => {
                  editOptions(
                    (stored) =>
                      stored.filter((_entry, place) => place !== index),
                    true,
                  );
                  focusOn(
                    `${list}[${index}].text`,
                    `${list}[${index - 1}].text`,
                    'add-option',
                  );
                }}
              >
                <DeleteIcon fontSize="small" />
              </CardButton>
            )}
          </Box>
        </Box>
      ))}
      {!readOnly && (
        <AddEntryButton
          name="add-option"
          count={options.length}
          entries="options"
          disabled={options.some((_option, index) => textProblem(index))}
          onClick={() => {
            editOptions(
              (stored) => [...stored, { text: '', correct: !isSingle }],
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
  name,
  question: { typeAttributes },
  readOnly,
  editQuestion,
  focusOn,
}: QuizQuestionFieldsProps) {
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
    <CardList title="Matches *">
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
            <CardButton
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
            >
              <DeleteIcon fontSize="small" />
            </CardButton>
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
