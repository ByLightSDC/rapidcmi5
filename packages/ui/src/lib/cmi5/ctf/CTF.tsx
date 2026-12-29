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

import Grid from '@mui/material/Grid2';

import {
  type ComponentProps,
  useCallback,
  useContext,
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
  alpha,
  Paper,
  SxProps,
  Typography,
  useTheme,
} from '@mui/material';

/* Icons */
import UploadIcon from '@mui/icons-material/Upload';
import HourglassBottomIcon from '@mui/icons-material/HourglassBottom';
import InfoIcon from '@mui/icons-material/Info';
import OutlinedFlagIcon from '@mui/icons-material/OutlinedFlag';
import SportsScoreIcon from '@mui/icons-material/SportsScore';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import ReportIcon from '@mui/icons-material/Report';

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
import { Box, Stack } from '@mui/material';
import { ButtonInfoField, ButtonMainUi } from '../../utility/buttons';
import {
  CoursePresentationContext,
  useCoursePresentation,
} from '../mdx/contexts/PresentationContext';
import {
  maxFormWidths,
  useLessonThemeStyles,
} from '../hooks/useLessonThemeStyles';

import ScoreLabel from './ScoreLabel';
import QuestionInput, { isInAnotherField } from './QuestionInput';
import { FlagEffect } from './FlagEffect';
import { useToaster } from '../../utility/useToaster';
import { submitScoreMessage } from './constants';

const answerBoxGridSize = 3.8;
const attemptedLabel = '#Attempted';
const accuracyLabel = 'Flags';
const ctfButtonProps = {
  minWidth: 140,
  '&.Mui-disabled': {
    boxShadow: 0,
  },
};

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
  const [focused, setFocused] = useState<Element | null>(null);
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

  /* Lesson Theme */
  const { rc5Theme } = useCoursePresentation();
  const { outerActivitySxWithConstrainedWidth } = useLessonThemeStyles(
    rc5Theme,
    maxFormWidths.ctfPlayback,
  );

  const muiTheme = useTheme();
  const { palette } = muiTheme;
  const defaultHighContrastColor =
    palette.mode === 'light' ? 'common.white' : 'common.black';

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

  /**
   * UE Logs Question Box Focus
   */
  useEffect(() => {
    //console.log('UE isFocused', isFocused);
  }, [isFocused]);

  //#endregion

  const infoTag = (
    <ButtonInfoField
      infoIcon={<InfoIcon fontSize="small" color="info" />}
      alertProps={{
        icon: <InfoIcon fontSize="small" color="inherit" />,
        severity: 'info',
      }}
      message={`A score of ${passingScore}% is required to pass this activity`}
      props={{
        'aria-label': 'Required score',
        sx: {
          margin: 0,
        },
      }}
    />
  );

  return (
    ctfContent.questions && (
      <Box
        id="ctf-activity"
        className="paper-activity"
        sx={{
          ...outerSx,
        }}
        {...outerStyle}
      >
        <Box sx={{ padding: 2, ...innerSx }}>
          {ctfContent.title && (
            <Typography
              color="text.primary"
              align="center"
              variant="h3"
              style={{
                fontWeight: 800,
                paddingBottom: '8px',
                paddingTop: '12px',
              }}
            >
              {ctfContent.title}
            </Typography>
          )}
          {/* A longer activity with the same id can be past the last question. */}
          {ctfContent.questions[currentQuestionIndex] && (
            <div
              className="w-full prose-xl"
              style={{
                display: 'flex',
                flexDirection: 'column',
              }}
            >
              {keepsStored && <SavedAnswersNotice />}
              <Stack
                direction="row"
                spacing={4}
                useFlexGap
                sx={{
                  flexWrap: 'wrap',
                  padding: '8px',
                  displat: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'center',
                  rowGap: 1,
                }}
              >
                <ScoreLabel
                  label={attemptedLabel}
                  value={`${numAttempted}/${ctfContent.questions.length}`}
                />

                <ScoreLabel
                  label={accuracyLabel}
                  value={`${numCorrect}`}
                  startIconDisplay={<OutlinedFlagIcon color="success" />}
                />

                <ScoreLabel label="Score" value={`${accuracy}%`}>
                  <>
                    {infoTag}
                    {accuracy >= passingScore ? (
                      <>
                        <SportsScoreIcon
                          color="success"
                          sx={{ marginLeft: '8px' }}
                        />
                        <Typography
                          component="span"
                          color="success"
                          variant="h6"
                        >
                          Pass
                        </Typography>
                      </>
                    ) : numAttempted === ctfContent.questions.length ? (
                      <>
                        <ReportIcon color="error" sx={{ marginLeft: '8px' }} />
                        <Typography component="span" color="error" variant="h6">
                          Fail
                        </Typography>
                      </>
                    ) : (
                      <>
                        <HourglassBottomIcon
                          color="info"
                          sx={{ marginLeft: '8px' }}
                        />
                        <Typography
                          component="span"
                          color="info"
                          variant="h6"
                          sx={{ lineHeight: 1.1 }}
                        >
                          In Progress
                        </Typography>
                      </>
                    )}
                  </>
                </ScoreLabel>
              </Stack>
              {/* aria-live region */}
              <div aria-live="polite" className="sr-only">
                Now answering:
                {ctfContent.questions[currentQuestionIndex].question}
              </div>
              <QuestionInput
                display={ctfContent.display}
                hintId={hintId}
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

              <Stack
                spacing={2}
                useFlexGap
                direction="row"
                sx={{
                  flexWrap: 'wrap',
                  margin: 1,
                  flexGrow: 1,
                  display: 'flex',
                  justifyContent: 'center',
                }}
              >
                <ButtonMainUi
                  sxProps={ctfButtonProps}
                  startIcon={<UploadIcon fontSize="small" />}
                  disabled={
                    numAttempted !== ctfContent.questions.length || hasSubmitted
                  }
                  onClick={submitQuiz}
                >
                  Submit Score
                </ButtonMainUi>
                <ButtonMainUi
                  id="ctf-submit-answer"
                  sxProps={{ ...ctfButtonProps, minWidth: 140 }}
                  startIcon={null}
                  disabled={currentGrades[currentQuestionIndex] === 1}
                  onClick={() => handleSubmitAnswer(currentAnswer)}
                >
                  Score Answer
                </ButtonMainUi>
                <ButtonMainUi
                  id="ctf-reset"
                  sxProps={{ ...ctfButtonProps, minWidth: 100 }}
                  onClick={handleReset}
                  startIcon={<RestartAltIcon />}
                >
                  Reset All
                </ButtonMainUi>
              </Stack>
              <Typography
                color="text.primary"
                variant="caption"
                id={hintId}
                sx={{
                  display: 'flex',
                  justifyContent: 'center',
                  flexGrow: 1,
                }}
              >
                Use arrow keys at the start or end of your answer to switch
                questions.
              </Typography>
              <Grid
                container
                rowSpacing={0}
                columnSpacing={0} //this warps buttons
                sx={{ padding: '8px', width: '100%' }}
              >
                {ctfContent.questions.map(
                  (option: CTFQuestion, index: number) => {
                    let grade: undefined | 0 | 1 = undefined;

                    if (
                      Object.prototype.hasOwnProperty.call(currentGrades, index)
                    ) {
                      grade = currentGrades[index];
                    }

                    return (
                      <Grid
                        component="button"
                        type="button"
                        ref={
                          currentQuestionIndex === index
                            ? chosenCardRef
                            : undefined
                        }
                        aria-pressed={currentQuestionIndex === index}
                        key={`q${index}`}
                        size={answerBoxGridSize}
                        sx={{
                          display: 'flex',
                          alignItems: 'flex-start',
                          margin: '4px',
                          padding: '8px',

                          font: 'inherit',
                          textAlign: 'left',
                          borderRadius: 2,
                          background:
                            currentQuestionIndex === index && isFocused
                              ? palette.action.selected
                              : undefined,
                          backgroundColor:
                            currentQuestionIndex === index && isFocused
                              ? undefined
                              : defaultHighContrastColor,
                          border:
                            currentQuestionIndex === index && isFocused
                              ? `2px solid ${alpha(palette.primary.main, 0.8)}`
                              : `2px solid ${alpha(palette.primary.main, 0.4)}`,
                          transition: 'all 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
                          color: 'text.primary',
                          '&:disabled': {
                            backgroundColor: 'pink',
                            background: 'none',
                          },
                          '&:hover': {
                            background: alpha(palette.primary.main, 0.17),
                            borderColor: alpha(palette.primary.main, 0.3),
                            transform: 'translateY(-2px)',
                            boxShadow: alpha(palette.primary.main, 0.3),
                            cursor: 'pointer',
                          },
                        }}
                        onClick={() => handleSelectQuestion(index)}
                      >
                        {option.title && (
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                            }}
                          >
                            <div
                              style={{
                                display: 'flex',
                                flexDirection: 'row',
                              }}
                            >
                              {ctfContent.display?.shouldNumberQuestions && (
                                <Typography
                                  variant="body1"
                                  sx={{ padding: '8px', paddingTop: '0px' }}
                                >
                                  {`${index + 1}`}
                                </Typography>
                              )}
                              {option.title && (
                                <Typography
                                  variant="body1"
                                  sx={{ padding: '8px', paddingTop: '0px' }}
                                >
                                  {option.title}
                                </Typography>
                              )}
                              {grade === 0 && <FlagEffect isSuccess={false} />}
                              {grade === 1 && <FlagEffect />}
                            </div>
                            <Typography
                              component="span"
                              variant="h6"
                              sx={{
                                lineHeight: 1.3,
                              }}
                            >
                              {option.question}
                            </Typography>
                          </div>
                        )}
                        {!option.title && (
                          <>
                            {ctfContent.display?.shouldNumberQuestions && (
                              <Typography
                                variant="body1"
                                sx={{ padding: '8px', paddingTop: '0px' }}
                              >
                                {`${index + 1}`}
                              </Typography>
                            )}

                            <Typography
                              component="span"
                              variant="h6"
                              sx={{
                                lineHeight: 1.3,
                              }}
                            >
                              {option.question}
                            </Typography>
                            {grade === 0 && <FlagEffect isSuccess={false} />}
                            {grade === 1 && <FlagEffect />}
                          </>
                        )}
                      </Grid>
                    );
                  },
                )}
              </Grid>
            </div>
          )}
          {ctfContent.questions.length === 0 && (
            <Box sx={{ margin: '12px' }}>
              <Alert
                severity="info"
                sx={{ padding: '12px', maxWidth: '480px' }}
              >
                {noneFound}
              </Alert>
            </Box>
          )}
          <Box sx={{ minHeight: '12px' }} />
        </Box>
      </Box>
    )
  );
}

export default AuCTF;
