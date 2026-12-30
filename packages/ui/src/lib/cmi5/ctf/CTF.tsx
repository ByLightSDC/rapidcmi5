import { activityLayout } from '../../styles/theme/activities';
import {
  ActivityScore,
  AnswerType,
  AuContextProps,
  CTFContent,
  CTFQuestion,
  CTFState,
  OuterStyle,
  QuizCompletionEnum,
  RC5ActivityTypeEnum,
  defaultPassingScore,
} from '@rapid-cmi5/cmi5-build-common';

import {
  type ComponentProps,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useStore } from 'react-redux';

import { debugLog } from '../../utility/logger';
import useCTFGrader from './useCTFGrader';

import {
  Alert,
  Box,
  Button,
  ButtonBase,
  SxProps,
  Stack,
  Typography,
} from '@mui/material';
import { Flag, Info, RotateCcw, ShieldCheck, Upload } from 'lucide-react';
import { ToolbarButton } from '../../inputs/buttons/ToolButton';
import { controlSizes, productTokens } from '../../styles/theme';
import { ActivityBody, ActivityCard } from '../ActivityCard';

import {
  getAllCTFAnswers,
  hydrateCTFActivity,
  setCurrentCTFQuestion as setCurrentQuestion,
  resetCTFActivity as resetActivity,
  setCTFScore as setScore,
  setCurrentCTFAnswer as setCurrentAnswer,
} from './ctfReducer';
import { SavedAnswersNotice } from '../SavedAnswersNotice';
import { useCTFCache } from './useCTFCache';
import { useCTFState } from './useCTFState';
import { ButtonInfoField } from '../../utility/buttons';
import ScoreLabel from './ScoreLabel';
import QuestionInput, { isInAnotherField } from './QuestionInput';
import { FlagEffect } from './FlagEffect';
import { useToaster } from '../../utility/useToaster';
import { submitScoreMessage } from './constants';

/** Capture the Flag Activity
 * @param props
 * @returns
 */
export function AuCTF(props: ComponentProps<typeof CTFActivity>) {
  const lesson = useStore();
  const [shown, setShown] = useState({ lesson, count: 0 });
  if (shown.lesson !== lesson) setShown({ lesson, count: shown.count + 1 });

  // Another lesson or another activity id starts a new attempt.
  return (
    <CTFActivity
      key={`${shown.count}/${props.content.cmi5QuizId}`}
      {...props}
    />
  );
}

function CTFActivity({
  auProps,
  content,
  innerSx,
  outerSx,
  outerStyle,
}: {
  auProps: Partial<AuContextProps>;
  content: CTFContent;
  innerSx?: SxProps;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
}) {
  const {
    activeTab,
    getActivityCache,
    setActivityCache,
    setProgress,
    submitScore,
  } = auProps;
  const ctfContent = content;
  const [activityState, dispatch] = useCTFState(
    activeTab,
    ctfContent.cmi5QuizId,
  );
  const {
    currentAnswers,
    currentGrades,
    currentQuestion: currentQuestionIndex,
    score: savedScore,
    submitted: hasSubmitted,
  } = activityState;
  const currentAnswer = currentAnswers[currentQuestionIndex] || '';

  const hydrateCache = useCallback(
    (state: CTFState) => {
      dispatch(hydrateCTFActivity(state));
    },
    [dispatch],
  );

  const { keepsStored } = useCTFCache({
    activeTab,
    answers: currentAnswers,
    ctfId: ctfContent.cmi5QuizId,
    currentQuestion: currentQuestionIndex,
    grades: currentGrades,
    questionCount: ctfContent.questions.length,
    score: savedScore,
    submitted: hasSubmitted,
    getActivityCache,
    setActivityCache,
    hydrate: hydrateCache,
  });

  const {
    accuracy,
    numAttempted,
    numCorrect,
    gradeAnswer,
    resetGrader,
    setAccuracy,
    setNumAttempted,
    setNumCorrect,
  } = useCTFGrader(ctfContent, dispatch);

  const [isFocused, setIsFocused] = useState(currentQuestionIndex >= 0);

  const hintId = useId();
  const answerRef = useRef<HTMLInputElement>(null);
  const chosenCardRef = useRef<HTMLButtonElement>(null);
  const hasJustAnswered = useRef(false);
  /** The question at the start or chosen in this activity, until another one is shown. */
  const ownQuestion = useRef<number | null>(currentQuestionIndex);
  const displayToaster = useToaster();

  /* Constants */
  const noneFound = 'No Questions Found';
  const passingScore = ctfContent.passingScore ?? defaultPassingScore;

  /**
   * Selects question if it is available (no grade or bad grade)
   * Correct answers are skipped
   * Returns whether question was available
   */
  const isAvailable = useCallback(
    (questionIndex: number) => {
      debugLog(`check available ${questionIndex}`);
      if (Object.prototype.hasOwnProperty.call(currentGrades, questionIndex)) {
        if (currentGrades[questionIndex] === 0) {
          //bad grade
          debugLog(`found next incorrect question ${questionIndex}`);
          ownQuestion.current = questionIndex;
          dispatch(setCurrentQuestion(questionIndex));
          setIsFocused(true);
          return true;
        }
      } else {
        //no grade
        debugLog(`found next question ${questionIndex}`);
        ownQuestion.current = questionIndex;
        dispatch(setCurrentQuestion(questionIndex));
        setIsFocused(true);
        return true;
      }
      return false;
    },
    [currentQuestionIndex, currentGrades, setCurrentQuestion, dispatch],
  );

  /**
   * Starting with next question
   * Checks to determine next unanswered or incorrect question
   * And selects that question
   * @param {number} questionindex Current Question
   */
  const gotoNextAvailable = (questionindex: number) => {
    const startQuestionIndex = questionindex + 1;
    let jumpTo = undefined;

    for (let i = startQuestionIndex; i < ctfContent.questions.length; i++) {
      jumpTo = i;
      if (isAvailable(jumpTo)) {
        return;
      }
    }

    if (startQuestionIndex > 0) {
      for (let i = 0; i < startQuestionIndex; i++) {
        jumpTo = i;
        if (isAvailable(jumpTo)) {
          return;
        }
      }
    }

    debugLog('no available question found');
  };

  /**
   * Starting with previous question
   * Checks to determine previous unanswered or incorrect question
   * And selects that question
   * @param {number} questionindex Current Question
   */
  const gotoPrevAvailable = (questionindex: number) => {
    const startQuestionIndex = questionindex - 1;
    let jumpTo = undefined;
    for (let i = startQuestionIndex; i >= 0; i--) {
      jumpTo = i;
      if (isAvailable(jumpTo)) {
        return;
      }
    }

    if (startQuestionIndex < ctfContent.questions.length - 1) {
      for (let i = ctfContent.questions.length - 1; i >= questionindex; i--) {
        jumpTo = i;
        if (isAvailable(jumpTo)) {
          return;
        }
      }
    }

    debugLog('no available question found');
  };

  const handleNextQuestion = () => gotoNextAvailable(currentQuestionIndex);

  const handlePreviousQuestion = () => gotoPrevAvailable(currentQuestionIndex);

  /** Focuses the answer of this activity, because another one can be on the page. */
  const focusAnswer = () => answerRef.current?.focus({ preventScroll: true });

  /**
   * Reset Activity
   */
  const handleReset = useCallback(() => {
    debugLog('[CTF Activity] reset');
    setIsFocused(true);
    focusAnswer();
    resetGrader();
    ownQuestion.current = 0;
    dispatch(resetActivity());
  }, [dispatch, resetGrader, setIsFocused]);

  /**
   * Selection Question
   * @param {number} index
   */
  const handleSelectQuestion = (index: number) => {
    ownQuestion.current = index;
    dispatch(setCurrentQuestion(index));
    setIsFocused(true);
    // Another question takes the focus when it is shown.
    if (index === currentQuestionIndex) focusAnswer();
  };

  const handleAnswerChange = (input: AnswerType) => {
    dispatch(setCurrentAnswer(input));
  };

  /**
   * Score Answer
   * @param {AnswerType} input
   */
  const handleSubmitAnswer = (input: AnswerType) => {
    debugLog('[CTF] Submit Answer');
    dispatch(setCurrentAnswer(input));
    gradeAnswer(input, currentQuestionIndex);
    hasJustAnswered.current = true;
    setIsFocused(false);
    handleNextQuestion();
  };

  /**
   * Submit Score to LRS
   */
  const submitQuiz = () => {
    dispatch(setScore(accuracy));

    if (setProgress) {
      if (ctfContent.completionRequired === QuizCompletionEnum.Attempted) {
        setProgress(true);
      } else if (ctfContent.completionRequired === QuizCompletionEnum.Passed) {
        if (accuracy >= passingScore) {
          setProgress(true);
        }
      }
    }
    if (submitScore) {
      const scoreData: ActivityScore = {
        activityType: RC5ActivityTypeEnum.ctf,
        activityContent: content,
        scoreData: { allAnswers: getAllCTFAnswers({ auCTF: activityState }) },
      };

      submitScore(scoreData);
    }

    displayToaster({
      message: submitScoreMessage,
      severity: 'success',
    });
    // The button that was pressed is disabled now.
    chosenCardRef.current?.focus();
  };

  //#region UE

  /**
   * UI triggers focus on input element when question index changes
   * Updates question index ref used in key event handlers
   */
  useEffect(() => {
    if (ownQuestion.current !== null || !isInAnotherField(answerRef.current)) {
      focusAnswer();
    }
  }, [currentQuestionIndex]);

  /**
   * A right answer closes its field and its button. When no question is left to go
   * to, the focus moves to the card, which shows the result.
   */
  useEffect(() => {
    if (hasJustAnswered.current && currentGrades[currentQuestionIndex] === 1) {
      chosenCardRef.current?.focus();
    }
    hasJustAnswered.current = false;
  }, [currentGrades, currentQuestionIndex]);

  /**
   * UE updates accuracy score
   */
  useEffect(() => {
    const correct = Object.values(currentGrades).filter((x) => x === 1);
    const attempted = Object.values(currentGrades).filter(
      (x) => x === 0 || x === 1,
    );
    setNumCorrect(correct.length);
    setNumAttempted(attempted.length);
    if (attempted.length > 0) {
      const decimalAccuracy =
        (correct.length / (ctfContent.questions.length * 1.0)) * 100;

      setAccuracy(Math.round(decimalAccuracy * 10) / 10);
    } else {
      setAccuracy(0);
    }
  }, [currentGrades]);

  const single = ctfContent.questions.length === 1;
  const active = ctfContent.questions[currentQuestionIndex];
  const passed = accuracy >= passingScore;
  const finished = numAttempted === ctfContent.questions.length;

  const infoTag = (
    <ButtonInfoField
      buttonSxProps={activityLayout.target}
      infoIcon={<Info data-testid="InfoIcon" size={controlSizes.smallIcon} />}
      alertProps={{
        icon: <Info size={controlSizes.smallIcon} />,
        severity: 'info',
      }}
      message={`A score of ${passingScore}% is required to pass this activity`}
      props={{
        'aria-label': 'Required score',
        sx: {
          ...activityLayout.target,
          margin: 0,
        },
      }}
    />
  );

  const prompt = (option: CTFQuestion, index: number) => {
    const selected = index === currentQuestionIndex;
    const grade = currentGrades[index];
    return (
      <ButtonBase
        key={index}
        ref={selected ? chosenCardRef : undefined}
        aria-pressed={selected}
        onClick={() => handleSelectQuestion(index)}
        sx={{
          display: 'flex',
          gap: 1,
          alignItems: 'start',
          justifyContent: 'start',
          textAlign: 'left',
          borderRadius: 'var(--rc-control-radius)',
          color: 'text.primary',
          ...(single
            ? {
                width: '100%',
                ...activityLayout.target,
                font: 'inherit',
                letterSpacing: 'inherit',
              }
            : {
                minWidth: 0,
                border: 1,
                borderColor: selected && isFocused ? 'primary.main' : 'divider',
                p: 1.5,
                bgcolor:
                  selected && isFocused
                    ? 'action.selected'
                    : 'background.paper',
                '&:hover': { bgcolor: 'action.hover' },
              }),
        }}
      >
        {ctfContent.display?.shouldNumberQuestions && (
          <Typography component="span" color="text.primary">
            {index + 1}
          </Typography>
        )}
        <Stack component="span" gap={0.5}>
          {option.title && (
            <Typography component="span" variant="subtitle1" fontWeight="bold">
              {option.title}
            </Typography>
          )}
          <Typography
            component="span"
            color="text.primary"
            variant={single ? 'body1' : 'body2'}
            sx={
              single ? { font: 'inherit', color: 'var(--rc-text)' } : undefined
            }
          >
            {option.question}
          </Typography>
        </Stack>
        {grade !== undefined && (
          <Stack
            component="span"
            direction="row"
            alignItems="center"
            gap={0.5}
            ml="auto"
            flexShrink={0}
            color={grade ? 'success.main' : 'error.main'}
          >
            <FlagEffect isSuccess={grade === 1} decorative={single} />
            {single && (
              <Typography component="span" variant="body2">
                {grade ? 'Correct' : 'Incorrect'}
              </Typography>
            )}
          </Stack>
        )}
      </ButtonBase>
    );
  };

  return (
    <Box
      id="ctf-activity"
      className="paper-activity"
      sx={{ ...outerSx, boxShadow: 'none' }}
      {...outerStyle}
    >
      <ActivityCard
        sx={{
          ...innerSx,
          p: 0,
          mt: `${activityLayout.cardGap}px`,
          border: 'var(--rc-learner-rule)',
          boxShadow: 'var(--rc-shadow)',
        }}
      >
        <ActivityBody
          py={activityLayout.panelPadding}
          px={activityLayout.panelPadding}
        >
          <Stack gap={1.5}>
            <Stack
              direction="row"
              gap={1.5}
              alignItems="center"
              color="var(--rc-link)"
            >
              <ShieldCheck
                size={controlSizes.headerIcon}
                strokeWidth={controlSizes.stroke}
              />
              <Typography
                component="span"
                fontSize={controlSizes.text}
                lineHeight="var(--rc-prose-leading)"
                fontWeight="var(--rc-heading-weight)"
              >
                Capture the flag
              </Typography>
            </Stack>
            {ctfContent.title && ctfContent.title !== 'Capture the flag' && (
              <Typography
                variant="h3"
                fontSize={{
                  xs: activityLayout.compactTitle,
                  sm: productTokens.font.size.l,
                }}
                lineHeight={activityLayout.titleLeading}
              >
                {ctfContent.title}
              </Typography>
            )}
            {active && (
              <>
                {keepsStored && <SavedAnswersNotice />}
                {single && prompt(active, currentQuestionIndex)}
                <Stack
                  direction="row"
                  alignItems="center"
                  flexWrap="wrap"
                  columnGap={2}
                  rowGap={0.5}
                >
                  <ScoreLabel
                    label="#Attempted"
                    value={`${numAttempted}/${ctfContent.questions.length}`}
                  />
                  <ScoreLabel
                    label="Flags"
                    value={String(numCorrect)}
                    startIconDisplay={<Flag size={controlSizes.smallIcon} />}
                  />
                  <ScoreLabel label="Score" value={`${accuracy}%`}>
                    {infoTag}
                  </ScoreLabel>
                  <Typography
                    role="status"
                    variant="body2"
                    fontWeight="bold"
                    color={
                      passed
                        ? 'success.main'
                        : finished
                          ? 'error.main'
                          : 'text.secondary'
                    }
                  >
                    {passed ? 'Pass' : finished ? 'Fail' : 'In Progress'}
                  </Typography>
                </Stack>
                <div aria-live="polite" className="sr-only">
                  Now answering:{active.question}
                </div>
                <Stack
                  direction="row"
                  alignItems="center"
                  flexWrap="wrap"
                  gap={1.5}
                >
                  <QuestionInput
                    display={ctfContent.display}
                    hintId={single ? undefined : hintId}
                    answer={currentAnswer}
                    answerRef={answerRef}
                    currentGrades={currentGrades}
                    ownQuestion={ownQuestion}
                    questions={ctfContent.questions}
                    questionIndex={currentQuestionIndex}
                    handleAnswerChange={handleAnswerChange}
                    handleNextQuestion={handleNextQuestion}
                    handlePreviousQuestion={handlePreviousQuestion}
                    handleSubmitAnswer={handleSubmitAnswer}
                    numQuestions={ctfContent.questions?.length}
                  />

                  <Button
                    variant="contained"
                    sx={activityLayout.target}
                    id="ctf-submit-answer"
                    disabled={currentGrades[currentQuestionIndex] === 1}
                    onClick={() => handleSubmitAnswer(currentAnswer)}
                  >
                    Score Answer
                  </Button>
                </Stack>
                {!single && (
                  <Typography variant="caption" id={hintId}>
                    Use arrow keys at the start or end of your answer to switch
                    questions.
                  </Typography>
                )}
                <Stack direction="row" flexWrap="wrap" gap={1}>
                  <ToolbarButton
                    label="Submit Score"
                    variant="outlined"
                    Icon={Upload}
                    disabled={!finished || hasSubmitted}
                    onClick={submitQuiz}
                  />
                  <ToolbarButton
                    label="Reset All"
                    id="ctf-reset"
                    Icon={RotateCcw}
                    onClick={handleReset}
                  />
                </Stack>
                {!single && (
                  <Box
                    display="grid"
                    gap={1}
                    gridTemplateColumns={{
                      xs: '1fr',
                      sm: 'repeat(2,minmax(0,1fr))',
                      md: 'repeat(3,minmax(0,1fr))',
                    }}
                  >
                    {ctfContent.questions.map(prompt)}
                  </Box>
                )}
              </>
            )}
            {ctfContent.questions.length === 0 && (
              <Alert severity="info">{noneFound}</Alert>
            )}
          </Stack>
        </ActivityBody>
      </ActivityCard>
    </Box>
  );
}

export default AuCTF;
