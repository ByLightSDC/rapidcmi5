import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import useQuizGrader from './hooks/useQuizGrader';

import AuQuizQuestion from './QuizQuestion';
import QuizScore from './QuizScore';

/** Icons */
import ArrowBackIosIcon from '@mui/icons-material/ArrowBackIos';
import ArrowForwardIosIcon from '@mui/icons-material/ArrowForwardIos';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import SavedSearchIcon from '@mui/icons-material/SavedSearch';
import SearchOffIcon from '@mui/icons-material/SearchOff';

import {
  Alert,
  Box,
  CircularProgress,
  IconButton,
  Stack,
  SxProps,
  Tooltip,
  Typography,
} from '@mui/material';
import { debugLog } from '../../utility/logger';
import QuizReview from './QuizReview';
import QuestionNav from './QuestionNav';
import { SavedAnswersNotice } from '../SavedAnswersNotice';
import { usePersistQuizProgress } from './hooks/usePersistQuiz';
import { understoodAnswers, useHydrateQuiz } from './hooks/useHydrateQuiz';
import {
  AnswerType,
  AuContextProps,
  QuizContent,
  QuizQuestion,
  QuestionResponse,
  QuizCompletionEnum,
  ActivityScore,
  RC5ActivityTypeEnum,
  OuterStyle,
} from '@rapid-cmi5/cmi5-build-common';
import { ButtonMinorUi, ButtonMainUi } from '../../utility/buttons';
import { useCoursePresentation } from '../mdx/contexts/PresentationContext';
import {
  maxFormWidths,
  useLessonThemeStyles,
} from '../hooks/useLessonThemeStyles';

/** Says whether an answer counts, so that the quiz can be submitted. */
function hasAnswer(question: QuizQuestion, answer?: AnswerType): boolean {
  if (answer === undefined || answer === null) return false;
  switch (question.type) {
    case QuestionResponse.SelectAll:
      return Array.isArray(answer) && answer.length > 0;
    case QuestionResponse.MultipleChoice:
      return typeof answer === 'number' && answer >= 0;
    case QuestionResponse.Number:
      return true;
    case QuestionResponse.Matching:
      // A row whose right answer is empty may stay empty.
      return (
        Array.isArray(answer) &&
        (question.typeAttributes.matching ?? []).every(
          ({ response }, row) => !response || Boolean(answer[row]),
        )
      );
    default:
      return Boolean(answer);
  }
}

export function AuQuiz({
  auProps,
  content,
  innerSx,
  outerSx,
  outerStyle,
}: {
  auProps: Partial<AuContextProps>;
  content: QuizContent;
  innerSx?: SxProps;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
}) {
  const { getGrade, gradeQuiz } = useQuizGrader();
  const {
    setProgress,
    getActivityCache,
    submitScore,
    setActivityCache,
    activeTab,
    isAuthenticated,
    isTestMode,
  } = auProps;
  const noneFound =
    'During a lesson, questions appear here. There are currently no questions in this quiz.';
  const [currentQuestion, setCurrentQuestion] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [allAnswers, setAllAnswers] = useState<AnswerType[]>(
    Array(content.questions.length).fill(null),
  );
  /* Lesson Theme */
  const { rc5Theme } = useCoursePresentation();
  const { outerActivitySxWithConstrainedWidth } = useLessonThemeStyles(
    rc5Theme,
    maxFormWidths.quizPlayback,
  );

  const readyToHydrate = useMemo(() => {
    return isTestMode || isAuthenticated || false;
  }, [isTestMode, isAuthenticated]);

  const [isLoading, setIsLoading] = useState(true);
  const [keepsStored, setKeepsStored] = useState(false);

  // This cache autoloads the quiz with previous entries
  // Data is stored between window closes through LRS state
  // The cache is also stored in redux to allow for lower latency by skipping network calls

  const readyToPersist = useRef(false);
  const isReading = useRef(false);
  // The slide on which the learner has answered. An answer counts from the moment the
  // quiz is drawn, which can be before it is connected.
  const answeredOn = useRef<number | undefined>(undefined);
  // A number that is empty or only half typed stays on the page, and is stored as
  // not answered.
  const answersToStore = useMemo(
    () => understoodAnswers(content.questions, allAnswers),
    [content.questions, allAnswers],
  );

  const saveNow = usePersistQuizProgress({
    readyToPersist,
    answeredOn,
    setActivityCache,
    currentQuestion,
    allAnswers: answersToStore,
    quizId: content.cmi5QuizId,
    activeTab,
  });

  useHydrateQuiz({
    readyToHydrate,
    getActivityCache,
    quizId: content.cmi5QuizId,
    activeTab,
    setAllAnswers,
    setCurrentQuestion,
    readyToPersist,
    isReading,
    answeredOn,
    setIsLoading,
    setKeepsStored,
    questions: content.questions,
  });

  const [isSubmitted, setIsSubmitted] = useState(false);

  // The question and its answer have to change together, because the answer of one
  // question can be out of the range of another.
  const activeQuestion = content.questions[currentQuestion];
  const [score, setScore] = useState(0);
  const [showScore, setShowScore] = useState(false);
  const [showQuestion, setShowQuestion] = useState(true);
  const [showQuestionNav, setShowQuestionNav] = useState(false);
  const [showReviewAnswers, setShowReviewAnswers] = useState(false);

  // The numbers of the questions without an answer. They follow from the answers, so
  // answers that come back from an earlier launch count as well.
  const unansweredQuestions = content.questions.flatMap((question, index) =>
    hasAnswer(question, answersToStore[index]) ? [] : [index + 1],
  );

  // The question or the result that is shown, and how often the learner asked for one.
  const viewRef = useRef<HTMLDivElement>(null);
  const navToggleRef = useRef<HTMLButtonElement>(null);
  const [moves, setMoves] = useState(0);
  const moveFocus = () => setMoves((count) => count + 1);

  /**
   * Moves the focus to what the learner opened. The button that was pressed can be
   * gone or disabled by then. A field that took the focus itself keeps it.
   */
  useEffect(() => {
    if (moves > 0 && !viewRef.current?.contains(document.activeElement)) {
      viewRef.current?.focus();
    }
  }, [moves]);

  const closeQuestionNav = (show: boolean) => {
    setShowQuestionNav(show);
    navToggleRef.current?.focus();
  };

  const handleNextQuestion = () => {
    moveFocus();
    setCurrentQuestion(currentQuestion + 1);
  };

  const handlePrevQuestion = () => {
    moveFocus();
    setCurrentQuestion(currentQuestion - 1);
  };

  const submitQuiz = () => {
    moveFocus();
    setIsSubmitted(true);
    saveNow();

    // Trim whitespace from string answers before grading
    const trimmedAnswers = allAnswers.map((answer, index) => {
      const question = content.questions[index];
      if (
        question.type === QuestionResponse.FreeResponse ||
        question.type === QuestionResponse.TrueFalse ||
        question.type === QuestionResponse.Number
      ) {
        return typeof answer === 'string' ? answer.trim() : answer;
      }
      return answer;
    });

    const quizScore = gradeQuiz(content.questions, trimmedAnswers);
    setScore(quizScore);

    if (setProgress) {
      if (content.completionRequired === QuizCompletionEnum.Attempted) {
        setProgress(true);
      } else if (content.completionRequired === QuizCompletionEnum.Passed) {
        if (quizScore >= content.passingScore) {
          setProgress(true);
        }
      }
    }

    if (submitScore) {
      const scoreData: ActivityScore = {
        activityType: RC5ActivityTypeEnum.quiz,
        activityContent: content,
        scoreData: { allAnswers: trimmedAnswers },
      };
      submitScore(scoreData);
      console.log('submit score');
    }

    handleShowScore();
  };

  const handleShowScore = () => {
    setShowScore(true);
    setShowReviewAnswers(false);
    setShowQuestion(false);
  };

  const reviewAnswers = () => {
    moveFocus();
    setShowQuestion(true);
    setShowScore(false);
    setShowReviewAnswers(true);
    setShowQuestionNav(true);
  };

  const handleReset = () => {
    debugLog('[Quiz] reset');
    answeredOn.current = undefined;
    setAttempt((number) => number + 1);
    setCurrentQuestion(0);
    setIsSubmitted(false);
    setShowScore(false);
    setShowReviewAnswers(false);
    setShowQuestion(true);
    setShowQuestionNav(false);
    setAllAnswers(Array(content.questions.length).fill(null));
  };

  /** The learner empties the quiz, which replaces what is stored. */
  const startAgain = () => {
    moveFocus();
    readyToPersist.current = !isReading.current;
    setKeepsStored(false);
    handleReset();
  };

  const goToQuestion = (question: number) => {
    moveFocus();
    setCurrentQuestion(question - 1);
  };

  const handlePickAnswer = (answer: AnswerType) => {
    const qtype = content.questions[currentQuestion].type;
    // From here on the answers on the page replace the stored ones, also when those
    // could not be read or shown. Until the read has ended they wait.
    readyToPersist.current = Boolean(getActivityCache) && !isReading.current;
    answeredOn.current = activeTab;
    setKeepsStored(false);

    if (qtype === QuestionResponse.SelectAll) {
      const answerIndex = answer as number;

      const currentAnswers = Array.isArray(allAnswers[currentQuestion])
        ? [...(allAnswers[currentQuestion] as number[])]
        : [];

      // Toggle the answer
      const updatedAnswers = currentAnswers.includes(answerIndex)
        ? currentAnswers.filter((a) => a !== answerIndex) // remove
        : [...currentAnswers, answerIndex]; // add

      const updated = [...allAnswers];
      updated[currentQuestion] = updatedAnswers;
      setAllAnswers(updated);
    } else if (qtype === QuestionResponse.MultipleChoice) {
      const updated = [...allAnswers];
      updated[currentQuestion] = answer;
      setAllAnswers(updated);
    } else if (qtype === QuestionResponse.TrueFalse) {
      const updated = [...allAnswers];
      updated[currentQuestion] = answer;
      setAllAnswers(updated);
    } else if (qtype === QuestionResponse.FreeResponse) {
      const updated = [...allAnswers];
      updated[currentQuestion] = answer;
      setAllAnswers(updated);
    } else if (qtype === QuestionResponse.Number) {
      const updated = [...allAnswers];
      updated[currentQuestion] = answer as number;
      setAllAnswers(updated);
    } else if (qtype === QuestionResponse.Matching) {
      const updated = [...allAnswers];
      updated[currentQuestion] = answer as string[];
      setAllAnswers(updated);
    }
  };

  const toggleQuestionNav = useCallback(() => {
    setShowQuestionNav(!showQuestionNav);
  }, [showQuestionNav]);

  const isSubmitEnabled =
    !showReviewAnswers && unansweredQuestions.length === 0;

  useEffect(() => {
    handleReset();
  }, [content]);

  useEffect(() => {
    if (isSubmitted) {
      handleShowScore();
    }
  }, [isSubmitted]);

  return (
    <Box
      data-testid="activity-quiz"
      className="paper-activity"
      sx={{
        //REF Background backgroundColor: 'background.default',
        ...outerSx,
      }}
      {...outerStyle}
    >
      <Box sx={{ padding: 2, ...innerSx }}>
        {content.title && (
          <Typography
            color="text.primary"
            align="center"
            variant="h2"
            style={{
              fontWeight: 800,
              paddingBottom: '8px',
            }}
          >
            {content.title}
          </Typography>
        )}
        {isLoading && (
          <Box
            display="flex"
            flexDirection="column"
            alignItems="center"
            justifyContent="center"
            minHeight="200px"
          >
            <CircularProgress aria-label="Loading quiz" />
            <Typography variant="body1" sx={{ marginTop: 2 }}>
              Loading quiz...
            </Typography>
          </Box>
        )}
        {!isLoading && activeQuestion && (
          <>
            {keepsStored && <SavedAnswersNotice />}
            {showQuestion && (
              <>
                <AuQuizQuestion
                  // A question keeps its picked choices, so each attempt gets a new one.
                  key={attempt}
                  viewRef={viewRef}
                  question={activeQuestion}
                  currentQuestion={currentQuestion}
                  numQuestions={content.questions.length}
                  currentAnswer={allAnswers[currentQuestion]}
                  handlePickAnswer={handlePickAnswer}
                  correctAnswer={
                    content.questions[currentQuestion]?.typeAttributes
                      ?.correctAnswer
                  }
                  isCorrect={isSubmitted ? getGrade(currentQuestion) : false}
                  isGraded={isSubmitted}
                />
                <div className="flex flex-row flex-wrap py-4 gap-4">
                  <div style={{ minWidth: '80px' }}>
                    <IconButton
                      ref={navToggleRef}
                      aria-label="find unanswered"
                      aria-expanded={showQuestionNav}
                      //size={'small'}
                      color="primary"
                      onClick={toggleQuestionNav}
                    >
                      <Tooltip
                        arrow
                        enterDelay={200}
                        enterNextDelay={500}
                        title="Find Question"
                        placement="bottom"
                      >
                        <>
                          {showQuestionNav && <SearchOffIcon />}
                          {!showQuestionNav && <SavedSearchIcon />}
                        </>
                      </Tooltip>
                    </IconButton>
                    {!isSubmitted && (
                      <IconButton
                        aria-label="Reset"
                        color="primary"
                        onClick={startAgain}
                      >
                        <Tooltip
                          arrow
                          enterDelay={200}
                          enterNextDelay={500}
                          title="Reset"
                          placement="bottom"
                        >
                          <RestartAltIcon />
                        </Tooltip>
                      </IconButton>
                    )}
                  </div>
                  <div
                    style={{
                      flexGrow: 1,
                      display: 'flex',
                      justifyContent: 'center',
                    }}
                  >
                    <ButtonMinorUi
                      aria-label="Previous Question"
                      startIcon={null}
                      sxProps={{ marginRight: '4px' }}
                      endIcon={
                        <ArrowBackIosIcon
                          color="primary"
                          sx={{
                            padding: '0px',
                            margin: '0px',
                          }}
                        />
                      }
                      onClick={handlePrevQuestion}
                      disabled={currentQuestion <= 0 ? true : false}
                      tooltip="Previous Question"
                    ></ButtonMinorUi>

                    <ButtonMinorUi
                      aria-label="Next Question"
                      onClick={handleNextQuestion}
                      disabled={
                        currentQuestion >= content.questions.length - 1
                          ? true
                          : false
                      }
                      sxProps={{ marginLeft: '4px' }}
                      startIcon={null}
                      tooltip="Next Question"
                      endIcon={
                        <ArrowForwardIosIcon
                          color="primary"
                          sx={{
                            padding: '0px',
                            margin: '0px',
                          }}
                        />
                      }
                    ></ButtonMinorUi>
                  </div>
                  {!isSubmitted && (
                    <Stack
                      direction="row"
                      spacing={1.5}
                      sx={{ alignItems: 'center' }}
                    >
                      {/* Submit stays disabled until every question has an answer.
                          Say how many are left, so a grey button is not a mystery. */}
                      {unansweredQuestions.length > 0 && (
                        <Typography
                          variant="caption"
                          color="text.secondary"
                          role="status"
                        >
                          {unansweredQuestions.length} left to answer
                        </Typography>
                      )}
                      <ButtonMainUi
                        disabled={!isSubmitEnabled}
                        sxProps={{ maxWidth: '180px' }}
                        onClick={submitQuiz}
                      >
                        Submit
                      </ButtonMainUi>
                    </Stack>
                  )}
                  {isSubmitted && (
                    <ButtonMainUi
                      sxProps={{ maxWidth: '180px' }}
                      startIcon={<RestartAltIcon />}
                      onClick={startAgain}
                    >
                      Retake
                    </ButtonMainUi>
                  )}
                </div>
                {!showReviewAnswers && showQuestionNav && (
                  <QuestionNav
                    content={content}
                    currentQuestion={currentQuestion}
                    unansweredQuestions={unansweredQuestions}
                    goToQuestion={goToQuestion}
                    setShowQuestionNav={closeQuestionNav}
                  />
                )}
                {showReviewAnswers && showQuestionNav && (
                  <QuizReview
                    content={content}
                    currentQuestion={currentQuestion}
                    getGrade={getGrade}
                    goToQuestion={goToQuestion}
                    setShowQuestionNav={closeQuestionNav}
                  />
                )}
              </>
            )}

            {showScore && (
              <Stack
                ref={viewRef}
                role="group"
                aria-label="Quiz result"
                tabIndex={-1}
                direction="column"
                sx={{ justifyContent: 'center', alignItems: 'center' }}
                spacing={1}
              >
                <QuizScore quiz={content} score={score} />

                <ButtonMainUi
                  sxProps={{ maxWidth: '180px' }}
                  startIcon={<SavedSearchIcon />}
                  onClick={reviewAnswers}
                >
                  Review Answers
                </ButtonMainUi>
                <ButtonMainUi
                  sxProps={{ maxWidth: '180px' }}
                  startIcon={<RestartAltIcon />}
                  onClick={startAgain}
                >
                  Try Again
                </ButtonMainUi>
              </Stack>
            )}
          </>
        )}
        {!isLoading && !activeQuestion && (
          <Box sx={{ margin: '12px' }}>
            <Alert
              severity="info"
              sx={{
                backgroundColor: 'transparent',
                borderColor: 'transparent',
                padding: '12px',
                maxWidth: '640px',
              }}
            >
              {noneFound}
            </Alert>
          </Box>
        )}
      </Box>
    </Box>
  );
}
