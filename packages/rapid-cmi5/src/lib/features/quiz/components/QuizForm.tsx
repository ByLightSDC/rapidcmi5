import { Box, SxProps } from '@mui/material';
import { UseFormReturn } from 'react-hook-form';

/* MUI */
import { featureFlagShouldShowKSATs } from '../../../featureFlags';

import * as yup from 'yup';

import {
  RC5ActivityTypeEnum,
  QuizContent,
  CTFContent,
  QuizCompletionEnum,
  MoveOnCriteriaEnum,
  QuizQuestion,
  QuestionBankApi,
  convertFromApi,
  OuterStyle,
  QuizVarations,
} from '@rapid-cmi5/cmi5-build-common';
import {
  ENUM_GROUP,
  REQUIRED_ERROR,
  REQUIRED_ENTRY,
  SPECIFY_AT_LEAST_ONE_ERROR,
  FieldCaptureContext,
  FormControlUIProvider,
  FormCrudType,
  FormStateType,
  MiniForm,
  debugLogError,
  useFieldVerifier,
  useQuizBankApi,
} from '@rapid-cmi5/ui';

import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import AddToQuizBankForm from '../../quizBank/components/AddToQuizBankModal';
import QuizBankSearchForm from '../../quizBank/components/SearchQuizBankModal';
import { QuizQuestionCard } from './QuizQuestionCard';
import { questionSchema } from './quizQuestionProblems';
import { isRecord } from './quizQuestionRules';
import { QuizSettings } from './QuizSettings';

const passingScoreName = () => 'Passing %';
const MIN_PASSING_SCORE = 0;
const MAX_PASSING_SCORE = 100;
const MIN_PASSING_SCORE_ERROR = `There is a minimum value of ${MIN_PASSING_SCORE}`;
const MAX_PASSING_SCORE_ERROR = `There is a maximum value of ${MAX_PASSING_SCORE}`;

const getPassingScoreRangeError = (score: unknown): string | undefined => {
  if (typeof score !== 'number') return undefined;
  if (score < MIN_PASSING_SCORE) return MIN_PASSING_SCORE_ERROR;
  if (score > MAX_PASSING_SCORE) return MAX_PASSING_SCORE_ERROR;
  return undefined;
};

const completionByCriteria: Record<MoveOnCriteriaEnum, QuizCompletionEnum> = {
  [MoveOnCriteriaEnum.Completed]: QuizCompletionEnum.Completed,
  [MoveOnCriteriaEnum.Passed]: QuizCompletionEnum.Passed,
  [MoveOnCriteriaEnum.CompletedAndPassed]:
    QuizCompletionEnum.CompletedAndPassed,
  [MoveOnCriteriaEnum.NotApplicable]: QuizCompletionEnum.NotApplicable,
};

export const QuizForm = ({
  activityType,
  contextMenu,
  crudType,
  defaultFormData,
  deleteButton,
  innerSx,
  outerSx,
  outerStyle,
  onSave,
}: {
  activityType: QuizVarations;
  contextMenu?: JSX.Element;
  crudType: FormCrudType;
  defaultFormData: QuizContent | CTFContent;
  deleteButton?: JSX.Element;
  handleCloseModal?: () => void;
  innerSx?: SxProps;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
  onSave: (
    activity: RC5ActivityTypeEnum,
    data: QuizContent | CTFContent,
  ) => void;
}) => {
  const isCtf = activityType === RC5ActivityTypeEnum.ctf;

  const [isSearchBankOpen, setIsSearchBankOpen] = useState(false);
  const [bankQuestion, setBankQuestion] = useState<QuizQuestion | null>(null);
  const { isQuizBankEnabled } = useQuizBankApi();
  // This is the score of the last save, or undefined when it had none. It is
  // saved again while the field holds a score that is out of range.
  const storedPassingScore = useRef(defaultFormData.passingScore);
  useEffect(() => {
    storedPassingScore.current = defaultFormData.passingScore;
  }, [defaultFormData]);
  // The autosave above keeps the stored score, so a score out of range is not
  // in the block yet and its draft stays pending with the reason.
  useFieldVerifier((values) => {
    const score =
      typeof values === 'object' && values !== null && 'passingScore' in values
        ? values.passingScore
        : undefined;
    const error = getPassingScoreRangeError(score);
    return error && score !== storedPassingScore.current ? error : undefined;
  }, passingScoreName);
  /* Lesson Theme */
  const validationSchema = yup.object().shape({
    //cmi5QuizId: read-only field auto populated/updated
    completionRequired: ENUM_GROUP(QuizCompletionEnum, false), // Optional for backward compatibility
    moveOnCriteria: ENUM_GROUP(MoveOnCriteriaEnum, true),
    passingScore: yup
      .number()
      .typeError('Must be an integer')
      .required(REQUIRED_ERROR)
      .integer('Must be an integer')
      .min(MIN_PASSING_SCORE, MIN_PASSING_SCORE_ERROR)
      .max(MAX_PASSING_SCORE, MAX_PASSING_SCORE_ERROR),
    ksats: yup.array().of(
      yup.object().optional().shape({
        element_identifier: REQUIRED_ENTRY,
      }),
    ),
    questions: yup
      .array()
      .of(questionSchema)
      .typeError(SPECIFY_AT_LEAST_ONE_ERROR)
      .min(1, SPECIFY_AT_LEAST_ONE_ERROR),
  });

  const field = useContext(FieldCaptureContext);
  /** Saves what the form still holds back, unless the block refused it. */
  const saveWaiting = () => {
    const draft = field?.pendingDraft();
    if (!field || !draft || draft.error) return;
    // The field keeps the reason of a failure and shows it on a save.
    field
      .capture(new AbortController().signal)
      .catch((error) => debugLogError(error));
  };
  /**
   * Makes a change that is one step of Undo. Text that still waits is saved
   * before it, and the change itself is saved once the form has taken it.
   */
  const saveAtOnce = (change: () => void) => {
    saveWaiting();
    flushSync(change);
    saveWaiting();
  };

  const form = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = form.current;
    if (!element) return;
    // The slide acts on keys while the focus is in this form. Enter splits a
    // paragraph, also from a button. The slide listens on an element around
    // the form, below React, and it leaves Tab to the browser there.
    const keepKey = (event: KeyboardEvent) => {
      const { target, key } = event;
      if (!(target instanceof HTMLElement)) return;
      const isShortcut = event.ctrlKey || event.metaKey;
      // The slide does Undo and Redo for the form. It ignores characters, and
      // the number field checks them.
      if (isShortcut ? /^[yz]$/i.test(key) : key.length === 1) return;
      if (key === 'Tab') return;
      const isSelect = target.getAttribute('role') === 'combobox';
      // The arrows open a select and do nothing in the slide.
      if (isSelect && !isShortcut && /^Arrow(Up|Down)$/.test(key)) return;
      const isText =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement;
      // Escape closes the tooltip of a button, which listens on the page.
      if (key === 'Escape' && !isText) return;
      event.stopPropagation();
      if (key !== 'Enter') return;
      // Enter in a line of text would submit the form.
      if (
        target instanceof HTMLInputElement ||
        (target instanceof HTMLTextAreaElement && target.name === 'title')
      )
        event.preventDefault();
      if (isSelect) {
        // Space opens a select as Enter does, and the slide ignores it.
        event.preventDefault();
        target.dispatchEvent(
          new KeyboardEvent('keydown', { key: ' ', bubbles: true }),
        );
      }
    };
    element.addEventListener('keydown', keepKey);
    return () => element.removeEventListener('keydown', keepKey);
  }, []);

  const initial = useMemo(
    () => prepareQuestions(defaultFormData),
    [defaultFormData],
  );
  // Undo and deletion must not return numbers to the pool while the form is open.
  const lastNumber = useRef(initial.lastNumber);
  useEffect(() => {
    if (initial.lastNumber > lastNumber.current)
      lastNumber.current = initial.lastNumber;
  }, [initial]);

  const replacements = useRef(new Map<string, string>());
  const newQuestionId = () =>
    `${defaultFormData.cmi5QuizId}_q${++lastNumber.current}`;

  const onSaveAction = (data: QuizContent | CTFContent) => {
    if (data && !data.questions) {
      data.questions = [];
    }
    if (
      data.cmi5QuizId !== defaultFormData.cmi5QuizId &&
      Array.isArray(data.questions)
    ) {
      const prefix = `${defaultFormData.cmi5QuizId}_q`;
      const nextPrefix = `${data.cmi5QuizId}_q`;
      const renamed = { ...data };
      renamed.questions = data.questions.slice();
      data.questions.forEach((question, index) => {
        const id = question?.cmi5QuestionId;
        if (typeof id !== 'string' || !id.startsWith(prefix)) return;
        const target = nextPrefix + id.slice(prefix.length);
        let nextId = target;
        // The old quiz may already contain the target id on an unrelated question.
        if (initial.ids.has(target)) {
          nextId = replacements.current.get(target) ?? target;
          while (initial.ids.has(nextId)) {
            nextId = `${nextPrefix}${++lastNumber.current}`;
          }
          replacements.current.set(target, nextId);
        }
        renamed.questions[index] = { ...question, cmi5QuestionId: nextId };
      });
      data = renamed;
    }

    // Sync completionRequired with moveOnCriteria for backward compatibility
    // This ensures both fields have the same value so existing code that reads completionRequired will work
    if (data?.moveOnCriteria) {
      data.completionRequired = completionByCriteria[data.moveOnCriteria];
    }

    // Autosave does not validate, so an out of range score is not saved here.
    // The stored score is kept as it is, even when it is out of range itself,
    // because changing it would change which learners pass.
    if (getPassingScoreRangeError(data?.passingScore)) {
      data.passingScore = storedPassingScore.current;
    } else {
      storedPassingScore.current = data?.passingScore;
    }

    if (onSave) {
      onSave(RC5ActivityTypeEnum.quiz, data);
    }
  };

  /**
   * Returns form fields unique to this form
   * @param {UseFormReturn} formMethods React hook form methods
   * @param {FormStateType} formState React hook form state fields (ex. errors, isValid)
   * @return {JSX.Element} Render elements
   */
  const getFormFields = (
    formMethods: UseFormReturn,
    formState: FormStateType,
  ): JSX.Element => {
    const { getValues, setValue } = formMethods;
    const { errors } = formState;
    // An autosave clears the form errors, so the range is checked again here to
    // keep the author informed that the score in the field is not saved.
    const passingScoreError =
      errors?.passingScore?.message ??
      getPassingScoreRangeError(getValues('passingScore'));
    const handleModalResponse = (selectedQuestions: QuestionBankApi[]) => {
      const updatedQuestions = [
        ...(getValues('questions') || []),
        ...selectedQuestions.map((question) => ({
          ...convertFromApi(question),
          cmi5QuestionId: newQuestionId(),
        })),
      ];

      saveAtOnce(() =>
        setValue('questions', updatedQuestions, {
          shouldDirty: true,
          shouldValidate: true,
        }),
      );

      setIsSearchBankOpen(false);
    };
    return (
      <>
        {bankQuestion && isQuizBankEnabled && (
          <AddToQuizBankForm
            closeModal={() => setBankQuestion(null)}
            question={bankQuestion}
          />
        )}
        {isSearchBankOpen && isQuizBankEnabled && (
          <QuizBankSearchForm
            submitForm={handleModalResponse}
            closeModal={() => setIsSearchBankOpen(false)}
            activityType={activityType}
          />
        )}
        <QuizQuestionCard
          tools={
            contextMenu || deleteButton ? (
              <>
                {contextMenu}
                {deleteButton}
              </>
            ) : undefined
          }
          settingsError={Boolean(
            passingScoreError ||
              errors?.moveOnCriteria ||
              (featureFlagShouldShowKSATs && errors?.ksats),
          )}
          settings={
            <QuizSettings
              crudType={crudType}
              errors={errors}
              formMethods={formMethods}
              passingScoreError={passingScoreError}
            />
          }
          formMethods={formMethods}
          isCtf={isCtf}
          readOnly={crudType === FormCrudType.view}
          saveAtOnce={saveAtOnce}
          newQuestionId={newQuestionId}
          onAddToBank={isQuizBankEnabled ? setBankQuestion : undefined}
          onSearchBank={
            isQuizBankEnabled ? () => setIsSearchBankOpen(true) : undefined
          }
        />
      </>
    );
  };

  return (
    <FormControlUIProvider>
      <Box ref={form} sx={{ display: 'contents' }}>
        <MiniForm
          activity
          outerSx={outerSx}
          outerStyle={outerStyle}
          dataCache={initial.content}
          doAction={onSaveAction}
          formSxProps={innerSx ?? {}}
          getFormFields={getFormFields}
          loadingButtonText="Saving"
          shouldAutoSave={true}
          shouldCheckIsDirty={true}
          shouldDisplaySave={false}
          showPaper={false}
          submitButtonText="Save"
          validationSchema={validationSchema}
        />
      </Box>
    </FormControlUIProvider>
  );
};

/** Give missing or repeated ids to the form before an edit can move a question. */
function prepareQuestions(content: QuizContent | CTFContent) {
  const questions = content.questions;
  let lastNumber = 0n;
  const ids = new Set<string>();
  if (!Array.isArray(questions)) return { content, lastNumber, ids };

  const prefix = `${content.cmi5QuizId}_q`;
  for (const question of questions) {
    const id = question?.cmi5QuestionId;
    if (typeof id !== 'string' || !id.startsWith(prefix)) continue;
    const suffix = id.slice(prefix.length);
    if (/^[0-9]{1,20}$/.test(suffix) && BigInt(suffix) > lastNumber)
      lastNumber = BigInt(suffix);
  }
  const prepared = { ...content };
  prepared.questions = questions.slice();
  questions.forEach((question, index) => {
    if (!isRecord(question)) return;
    let id = question.cmi5QuestionId;
    if (typeof id !== 'string' || !id.trim() || ids.has(id)) {
      id = `${prefix}${++lastNumber}`;
    }
    ids.add(id);
    prepared.questions[index] = { ...question, cmi5QuestionId: id };
  });
  return { content: prepared, lastNumber, ids };
}
