import SearchIcon from '@mui/icons-material/Search';
import { MenuItem, SxProps } from '@mui/material';
import { UseFormReturn } from 'react-hook-form';

/* MUI */
import Grid from '@mui/material/Grid2';

import * as yup from 'yup';

import {
  RC5ActivityTypeEnum,
  QuizContent,
  CTFContent,
  QuizCompletionEnum,
  MoveOnCriteriaEnum,
  QuestionResponse,
  QuestionGrading,
  moveOnCriteriaOptions,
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
  defaultQuestion,
  FormControlIntegerField,
  FormControlSelectField,
  FormControlTextField,
  FormControlUIProvider,
  FormCrudType,
  FormFieldArray,
  FormStateType,
  MiniForm,
  tFormFieldRendererProps,
  ButtonModalMinorUi,
  useFieldVerifier,
  useQuizBankApi,
} from '@rapid-cmi5/ui';

import { useEffect, useRef, useState } from 'react';
import { featureFlagShouldShowKSATs } from '../../../featureFlags';
import { toTitleCase } from '../../../shared/forms/formUtils';
import LrsHeaderWithDetails from '../../../shared/forms/LrsStatementHelper';
import { KSATsFieldGroup } from '../../ksats/components/KSATsFieldGroup';
import AddToQuizBankForm from '../../quizBank/components/AddToQuizBankModal';
import QuizBankSearchForm from '../../quizBank/components/SearchQuizBankModal';
import { QuizQuestionsFieldGroup } from './QuizQuestionsFieldGroup';
import {
  isMissingCorrectOption,
  NO_CORRECT_OPTION_ERROR,
} from './quizQuestionRules';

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
  });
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
      .of(
        yup
          .object()
          .shape({
            question: REQUIRED_ENTRY,
            type: ENUM_GROUP(QuestionResponse, true),
            typeAttributes: yup.object().shape({
              correctAnswer: yup.mixed(), // string or number
              grading: ENUM_GROUP(QuestionGrading, true),
              options: yup
                .array()
                .of(
                  yup.object().shape({
                    text: REQUIRED_ENTRY,
                  }),
                )
                .typeError(SPECIFY_AT_LEAST_ONE_ERROR)
                .min(1, SPECIFY_AT_LEAST_ONE_ERROR),
            }),
          })
          .test('has-correct-option', (value, context) => {
            return isMissingCorrectOption(
              value?.type,
              value?.typeAttributes?.grading,
              value?.typeAttributes?.options,
            )
              ? context.createError({
                  path: `${context.path}.typeAttributes.options`,
                  message: NO_CORRECT_OPTION_ERROR,
                })
              : true;
          }),
      )
      .typeError(SPECIFY_AT_LEAST_ONE_ERROR)
      .min(1, SPECIFY_AT_LEAST_ONE_ERROR),
  });

  const onSaveAction = (data: QuizContent | CTFContent) => {
    // rename questionids to match quizName
    if (data?.questions && data.questions.length > 0) {
      const idPrefix = `${data.cmi5QuizId}_q`;
      data.questions.forEach((question, index) => {
        question.cmi5QuestionId = `${idPrefix}${index + 1}`;
      });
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
    const { control, getValues, setValue } = formMethods;
    const { errors } = formState;
    // An autosave clears the form errors, so the range is checked again here to
    // keep the author informed that the score in the field is not saved.
    const passingScoreError =
      errors?.passingScore?.message ??
      getPassingScoreRangeError(getValues('passingScore'));
    // The list disables Add while it gets errors of its rows only, so those are
    // left out here and an author can add questions while another is unfinished.
    const questionListErrors =
      Array.isArray(errors?.questions) && !errors.questions.root
        ? undefined
        : errors;

    /**
     * Renumbers the question ids based on reordering
     */
    const handleReorderQuestions = () => {
      const questions: (QuizContent | CTFContent)['questions'] =
        getValues('questions');
      questions.forEach((_question, index) => {
        setValue(`questions[${index}].cmi5QuestionId`, `q${index + 1}`);
      });
    };

    const mapBankQuestionToFormQuestion = (
      question: QuestionBankApi,
      index: number,
    ): QuizQuestion => {
      const converted = convertFromApi(question);
      converted.cmi5QuestionId = `q${index + 1}`;
      return converted;
    };

    const handleModalResponse = (selectedQuestions: QuestionBankApi[]) => {
      const existingQuestions = getValues('questions') || [];

      const mappedQuestions = selectedQuestions.map((question, idx) =>
        mapBankQuestionToFormQuestion(question, existingQuestions.length + idx),
      );

      const updatedQuestions = [...existingQuestions, ...mappedQuestions].map(
        (question, index) => ({
          ...question,
          cmi5QuestionId: `q${index + 1}`,
        }),
      );

      setValue('questions', updatedQuestions, {
        shouldDirty: true,
        shouldValidate: true,
      });

      setIsSearchBankOpen(false);
    };
    return (
      <>
        <Grid size={3}>
          <FormControlTextField
            control={control}
            placeholder="Activity Id"
            name={'cmi5QuizId'}
            label="Activity Id"
            error={Boolean(errors?.cmi5QuizId)}
            helperText={errors?.cmi5QuizId?.message}
            readOnly={crudType === FormCrudType.view}
            required
          />
        </Grid>

        <Grid size={4}>
          <FormControlIntegerField
            {...formMethods}
            control={control}
            error={Boolean(passingScoreError)}
            helperText={passingScoreError}
            name={'passingScore'}
            label="Passing %"
            readOnly={crudType === FormCrudType.view}
            required
          />
        </Grid>
        <Grid size={4}>
          <FormControlSelectField
            control={control}
            name={'moveOnCriteria'}
            required
            label="Move On Criteria"
            error={Boolean(errors?.moveOnCriteria)}
            helperText={errors?.moveOnCriteria?.message}
            readOnly={crudType === FormCrudType.view}
          >
            {moveOnCriteriaOptions.map((item) => (
              <MenuItem key={item} value={item}>
                {toTitleCase(item)}
              </MenuItem>
            ))}
          </FormControlSelectField>
        </Grid>
        <Grid size={11}>
          <FormControlTextField
            control={control}
            placeholder="Title"
            name={'title'}
            label="Title"
            error={Boolean(errors?.title)}
            helperText={errors?.title?.message}
            readOnly={crudType === FormCrudType.view}
          />
        </Grid>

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
        <Grid size={12}>
          <FormFieldArray
            errors={questionListErrors}
            allowReOrder={true}
            allowSingleItemView={true}
            arrayFieldName={`questions`}
            additionalButtons={
              isQuizBankEnabled
                ? [
                    <ButtonModalMinorUi
                      aria-label="search-question-bank"
                      id="search-question-bank-button"
                      size="small"
                      onClick={() => setIsSearchBankOpen(true)}
                      startIcon={<SearchIcon fontSize="small" />}
                    >
                      Quiz Bank
                    </ButtonModalMinorUi>,
                  ]
                : []
            }
            arrayRenderItem={(props: tFormFieldRendererProps) => {
              return (
                <QuizQuestionsFieldGroup
                  crudType={crudType}
                  formProps={{
                    ...props,
                    // The list gets no errors of single questions, so the
                    // errors of each question are passed on here.
                    indexedErrors: errors?.questions?.[props.rowIndex ?? 0],
                  }}
                  activityType={activityType}
                  onAddToBank={
                    isQuizBankEnabled ? (q) => setBankQuestion(q) : undefined
                  }
                />
              );
            }}
            defaultValues={{
              ...defaultQuestion,
              cmi5QuestionId: `q${getValues('questions')?.length + 1 || 1}`,
            }}
            defaultIsExpanded={false}
            defaultSingleItemView={true}
            deleteTooltip="Delete Question"
            expandId={`questions`}
            isExpandable={true}
            title="Questions"
            formMethods={formMethods}
            onReorderEntry={handleReorderQuestions}
          />
        </Grid>
        {featureFlagShouldShowKSATs && (
          <Grid size={11.5}>
            <KSATsFieldGroup
              formMethods={formMethods}
              crudType={crudType}
              //#REF scopedKsatsFieldName={scopedKsatsFieldName}
            />
          </Grid>
        )}

        <Grid size={11}>
          <LrsHeaderWithDetails activityType={RC5ActivityTypeEnum.quiz} />
        </Grid>
      </>
    );
  };

  return (
    <FormControlUIProvider>
      <MiniForm
        className="paper-activity"
        contextMenu={contextMenu}
        outerSx={outerSx}
        outerStyle={outerStyle}
        dataCache={defaultFormData}
        titleEndChildren={deleteButton}
        doAction={onSaveAction}
        formTitle={activityType === RC5ActivityTypeEnum.quiz ? 'Quiz' : 'CTF'}
        formWidth={null}
        formSxProps={{ width: '100%', flexGrow: 1, ...innerSx, margin: 0 }}
        getFormFields={getFormFields}
        loadingButtonText="Saving"
        shouldAutoSave={true}
        shouldCheckIsDirty={true}
        shouldDisplaySave={false}
        showPaper={false}
        submitButtonText="Save"
        validationSchema={validationSchema}
      />
    </FormControlUIProvider>
  );
};
