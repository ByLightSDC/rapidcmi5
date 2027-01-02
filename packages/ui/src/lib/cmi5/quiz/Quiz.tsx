import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';

import { isEqual } from 'lodash';
import useQuizGrader from './hooks/useQuizGrader';

import AuQuizQuestion from './QuizQuestion';
import QuizScore, { quizPassMark } from './QuizScore';

import {
  BadgeCheck,
  ChevronLeft,
  ChevronRight,
  RotateCcw,
  Search,
  SearchX,
  ListChecks,
} from 'lucide-react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Stack,
  SxProps,
  Typography,
} from '@mui/material';
import { ToolButton, ToolbarButton } from '../../inputs/buttons/ToolButton';
import { activityLayout } from '../../styles/theme/activities';
import { controlSizes, learnerLayout, productTokens } from '../../styles/theme';
import { ActivityBody, ActivityCard, ActivityBand } from '../ActivityCard';
import { debugLog } from '../../utility/logger';
import QuestionNav from './QuestionNav';
import { SavedAnswersNotice } from '../SavedAnswersNotice';
import { usePersistQuizProgress } from './hooks/usePersistQuiz';
import { understoodAnswers, useHydrateQuiz } from './hooks/useHydrateQuiz';
import {
  AnswerType,
  AuContextProps,
  QuestionGrading,
  QuizContent,
  QuizQuestion,
  QuestionResponse,
  QuizCompletionEnum,
  ActivityScore,
  RC5ActivityTypeEnum,
  OuterStyle,
} from '@rapid-cmi5/cmi5-build-common';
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
  submittedAnswers,
  earlierPass,
  content,
  innerSx,
  outerSx,
  outerStyle,
}: {
  auProps: Partial<AuContextProps>;
  submittedAnswers?: AnswerType[];
  earlierPass?: 'kept' | 'unconfirmed';
  content: QuizContent;
  innerSx?: SxProps;
  outerSx?: SxProps;
  outerStyle?: OuterStyle;
}) {
  const { getGrade, gradeQuiz } = useQuizGrader();
  const positionId = useId();
  const reviewGrade = (index: number) =>
    content.questions[index].typeAttributes?.grading === QuestionGrading.None
      ? undefined
      : getGrade(index);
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

  const trimmedAnswers = useMemo(
    () =>
      allAnswers.map((answer) =>
        typeof answer === 'string' ? answer.trim() : answer,
      ),
    [allAnswers],
  );

  const submitQuiz = () => {
    moveFocus();
    setIsSubmitted(true);
    saveNow();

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
    auProps.dismissResult?.();
    moveFocus();
    setShowQuestion(true);
    setShowScore(false);
    setShowReviewAnswers(true);
    setCurrentQuestion(0);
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
    canRestore.current = false;
    auProps.dismissResult?.();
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
    canRestore.current = false;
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

  // The answer cache and the result can arrive in either order. A draft from
  // a later attempt must stay editable even if the learner has already passed.
  const canRestore = useRef(true);
  useEffect(() => {
    if (
      !canRestore.current ||
      isLoading ||
      !submittedAnswers ||
      unansweredQuestions.length
    )
      return;
    if (!isEqual(trimmedAnswers, submittedAnswers)) return;
    canRestore.current = false;
    setScore(gradeQuiz(content.questions, submittedAnswers));
    setIsSubmitted(true);
  }, [
    isLoading,
    submittedAnswers,
    allAnswers,
    unansweredQuestions.length,
    content.questions,
    gradeQuiz,
    trimmedAnswers,
  ]);

  const hasNext = currentQuestion < content.questions.length - 1;
  const passMark = quizPassMark(content);
  return (
    <Box data-testid="activity-quiz" sx={outerSx} {...outerStyle}>
      {content.title && (
        <Typography
          variant="h2"
          color="var(--rc-heading)"
          fontSize={{
            xs: activityLayout.compactTitle,
            sm: productTokens.font.size.l,
          }}
          lineHeight={activityLayout.titleLeading}
          sx={{
            mt: `${activityLayout.titleGap}px`,
            mb: `${activityLayout.titleInset}px`,
          }}
        >
          {content.title}
        </Typography>
      )}
      <ActivityCard sx={{ ...innerSx, p: 0 }}>
        {!isLoading && activeQuestion && (
          <ActivityBand>
            <BadgeCheck size={controlSizes.headerIcon} aria-hidden />
            <span id={positionId}>
              {showScore
                ? 'Quiz result'
                : `Question ${currentQuestion + 1} of ${content.questions.length}`}
            </span>
            {passMark != null && (
              <Box
                component="span"
                ml="auto"
                color="var(--rc-text)"
                fontWeight="medium"
              >
                {passMark}% to pass
              </Box>
            )}
          </ActivityBand>
        )}
        <ActivityBody>
          {isLoading && (
            <Box
              display="flex"
              flexDirection="column"
              alignItems="center"
              justifyContent="center"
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
                    positionId={positionId}
                    viewRef={viewRef}
                    question={activeQuestion}
                    currentQuestion={currentQuestion}
                    currentAnswer={allAnswers[currentQuestion]}
                    handlePickAnswer={handlePickAnswer}
                    correctAnswer={
                      content.questions[currentQuestion]?.typeAttributes
                        ?.correctAnswer
                    }
                    isCorrect={
                      isSubmitted ? reviewGrade(currentQuestion) : undefined
                    }
                    isGraded={isSubmitted}
                  />
                  <Stack
                    direction="row"
                    alignItems="center"
                    flexWrap="wrap"
                    gap={1}
                    mt={2.5}
                    sx={{ [learnerLayout.phone.query]: { gap: 0 } }}
                  >
                    <ToolButton
                      ref={navToggleRef}
                      label="find unanswered"
                      hint="Find Question"
                      Icon={showQuestionNav ? SearchX : Search}
                      aria-expanded={showQuestionNav}
                      onClick={toggleQuestionNav}
                    />
                    {!isSubmitted && (
                      <ToolButton
                        label="Reset"
                        Icon={RotateCcw}
                        onClick={startAgain}
                      />
                    )}
                    {!isSubmitted && unansweredQuestions.length > 0 && (
                      <Typography
                        variant="caption"
                        color="text.secondary"
                        role="status"
                      >
                        {unansweredQuestions.length} left to answer
                      </Typography>
                    )}
                    <Stack
                      direction="row"
                      alignItems="center"
                      flexWrap="wrap"
                      gap={1}
                      ml="auto"
                      justifyContent="end"
                      sx={{ [learnerLayout.phone.query]: { gap: 0 } }}
                    >
                      {content.questions.length > 1 && (
                        <ToolButton
                          data-testid="minor-button"
                          label="Previous Question"
                          Icon={ChevronLeft}
                          onClick={handlePrevQuestion}
                          disabled={!currentQuestion}
                        />
                      )}
                      {hasNext && (
                        <Button
                          data-testid="minor-button"
                          variant="outlined"
                          aria-label="Next Question"
                          onClick={handleNextQuestion}
                          endIcon={
                            <ChevronRight size={controlSizes.smallIcon} />
                          }
                          sx={{
                            ...activityLayout.target,
                            fontSize: controlSizes.text,
                            lineHeight: controlSizes.leading,
                            letterSpacing: 'var(--rc-learner-tracking)',
                            px: 1.25,
                            color: 'var(--rc-heading)',
                            fontWeight: 500,
                            gap: 0.5,
                            borderColor: 'divider',
                            [learnerLayout.phone.query]: {
                              px: 0.5,
                              fontSize: productTokens.font.size.tip,
                              '& .MuiButton-endIcon': { display: 'none' },
                            },
                          }}
                        >
                          Next question
                        </Button>
                      )}
                      {isSubmitted ? (
                        <ToolbarButton
                          label="Try again"
                          Icon={RotateCcw}
                          variant="contained"
                          onClick={startAgain}
                        />
                      ) : (
                        <Button
                          variant={isSubmitEnabled ? 'contained' : 'outlined'}
                          disabled={!isSubmitEnabled}
                          onClick={submitQuiz}
                          sx={{
                            ...activityLayout.target,
                            fontSize: controlSizes.text,
                            lineHeight: controlSizes.leading,
                            letterSpacing: 'var(--rc-learner-tracking)',
                            px: 1.25,
                            ...(!isSubmitEnabled &&
                              hasNext && {
                                order: -1,
                                [learnerLayout.phone.query]: {
                                  display: 'none',
                                },
                              }),
                          }}
                        >
                          Submit
                        </Button>
                      )}
                    </Stack>
                  </Stack>
                  {showQuestionNav && (
                    <QuestionNav
                      content={content}
                      currentQuestion={currentQuestion}
                      getGrade={showReviewAnswers ? reviewGrade : undefined}
                      unansweredQuestions={unansweredQuestions}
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
                  <QuizScore
                    quiz={content}
                    score={score}
                    earlierPass={earlierPass}
                  />

                  <Stack
                    data-result-actions=""
                    direction="row"
                    flexWrap="wrap"
                    gap={1}
                    justifyContent="center"
                  >
                    <ToolbarButton
                      label="Review Answers"
                      variant="outlined"
                      Icon={ListChecks}
                      onClick={reviewAnswers}
                    >
                      Review answers
                    </ToolbarButton>
                    <ToolbarButton
                      label="Try again"
                      variant="contained"
                      Icon={RotateCcw}
                      onClick={startAgain}
                    />
                  </Stack>
                </Stack>
              )}
            </>
          )}
          {!isLoading && !activeQuestion && (
            <Alert severity="info">{noneFound}</Alert>
          )}
        </ActivityBody>
      </ActivityCard>
    </Box>
  );
}
