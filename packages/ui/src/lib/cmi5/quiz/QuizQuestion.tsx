import { RefObject, useId } from 'react';
import FreeResponse from './QuestionTypes/FreeResponse/QuestionFreeResponse';
import QuestionMultipleChoice from './QuestionTypes/MultipleChoice/QuestionMultipleChoice';
import TrueFalse from './QuestionTypes/TrueFalse/TrueFalse';
import SelectAll from './QuestionTypes/SelectAll/QuestionSelectAll';
import Matching from './QuestionTypes/Matching/QuestionMatching';
import { Box, Stack, Typography } from '@mui/material';
import { ResultBadge } from './ResultBadge';
import { ActivityHeading } from '../ActivityCard';
import { controlSizes, productTokens } from '../../styles/theme';
import { MarkdownConvertorQuiz } from '../markdown/MarkdownConvertor';
import {
  QuizQuestion,
  AnswerType,
  QuestionResponse,
} from '@rapid-cmi5/cmi5-build-common';

const formats = {
  multipleChoice: ['Multiple choice', 'Choose one answer.'],
  selectAll: ['Select all that apply', 'Select all that apply.'],
  trueFalse: ['True / false', 'Choose one answer.'],
  matching: ['Matching', 'Choose a match for each term.'],
  freeResponse: ['Free response', 'Type a short answer.'],
  number: ['Number', 'Enter a number.'],
};

export default function AuQuizQuestion({
  question,
  currentQuestion,
  currentAnswer,
  handlePickAnswer,
  correctAnswer,
  isCorrect,
  isGraded,
  positionId,
  viewRef,
}: {
  question: QuizQuestion;
  currentQuestion: number;
  currentAnswer: AnswerType;
  handlePickAnswer: (answer: number | string | string[]) => void;
  correctAnswer: AnswerType;
  isCorrect?: boolean;
  isGraded: boolean;
  positionId: string;
  viewRef?: RefObject<HTMLDivElement>;
}) {
  const [kind, hint] = formats[question.type] ?? [];
  const labelId = useId();

  return (
    <Box
      sx={{ '&:focus': { outlineOffset: productTokens.focusWidth } }}
      ref={viewRef}
      className="mx-auto"
      role="group"
      aria-labelledby={`${positionId} ${labelId}`}
      tabIndex={-1}
    >
      <Box mb={2}>
        <Stack
          direction="row"
          alignItems="center"
          justifyContent="space-between"
          mb={1.375}
        >
          <Typography
            component="div"
            variant="caption"
            color="text.secondary"
            fontSize={productTokens.font.size.tip}
          >
            {kind}
          </Typography>
          {isGraded &&
            (question.type !== QuestionResponse.Matching ||
              isCorrect === undefined) && <ResultBadge correct={isCorrect} />}
        </Stack>
        <ActivityHeading role="heading" aria-level={3} id={labelId}>
          <MarkdownConvertorQuiz
            key={`${currentQuestion} ${question.question}`}
            markdown={question.question}
          />
        </ActivityHeading>
        <Typography
          component="div"
          color="text.secondary"
          fontSize={controlSizes.actionText}
          mt={0.75}
        >
          {hint}
        </Typography>
      </Box>
      <div>
        {(question.type === QuestionResponse.FreeResponse ||
          question.type === QuestionResponse.Number) && (
          <FreeResponse
            question={question}
            currentQuestion={currentQuestion}
            currentAnswer={currentAnswer as string}
            handlePickAnswer={handlePickAnswer}
            correctAnswer={correctAnswer as string}
            isCorrect={isCorrect}
            isGraded={isGraded}
          />
        )}

        {question.type === QuestionResponse.MultipleChoice && (
          <QuestionMultipleChoice
            question={question}
            currentQuestion={currentQuestion}
            currentAnswer={currentAnswer as number}
            handlePickAnswer={handlePickAnswer}
            correctAnswer={correctAnswer as string}
            isCorrect={isCorrect}
            isGraded={isGraded}
          />
        )}
        {question.type === QuestionResponse.TrueFalse && (
          <TrueFalse
            currentAnswer={currentAnswer as string}
            currentQuestion={currentQuestion}
            handlePickAnswer={handlePickAnswer}
            correctAnswer={correctAnswer as string}
            isCorrect={isCorrect}
            isGraded={isGraded}
          />
        )}
        {question.type === QuestionResponse.SelectAll && (
          <SelectAll
            question={question}
            currentQuestion={currentQuestion}
            currentAnswers={currentAnswer as number[]}
            handlePickAnswer={handlePickAnswer}
            isCorrect={isCorrect}
            isGraded={isGraded}
          />
        )}
        {question.type === QuestionResponse.Matching && (
          <Matching
            question={question}
            currentQuestion={currentQuestion}
            currentAnswers={currentAnswer as string[]}
            handlePickAnswer={handlePickAnswer}
            isCorrect={isCorrect}
            isGraded={isGraded}
          />
        )}
      </div>
    </Box>
  );
}
