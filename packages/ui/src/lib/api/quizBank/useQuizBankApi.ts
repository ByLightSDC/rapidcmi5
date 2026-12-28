import {
  currentQuizBankApiVersion,
  QuizQuestion,
} from '@rapid-cmi5/cmi5-build-common';
import { useQuizBankClient } from '../../contexts/ApiContext';
import { questionKey } from './queryKeys';
import { useQueryClient } from '@tanstack/react-query';
import { keepPageOf } from '../keepPage';

export function useQuizBankApi() {
  const { enabled, client, session } = useQuizBankClient();
  const queryClient = useQueryClient();

  /**
   * Paged search over the Quiz Bank library, sorted by `dateEdited desc`.
   * Keeps the last page of this session so the result list does not flash
   * empty between pages. Pass `questionType: 'freeResponse'` to restrict to
   * free-response questions (used by the code-runner question picker).
   */
  const searchQuestions = (
    search: string,
    limit: number,
    offset: number,
    questionType?: 'freeResponse',
  ) => {
    return client.getQuestions.useQuery({
      queryKey: [
        questionKey,
        session,
        {
          search,
          limit,
          offset,
          sortBy: 'dateEdited',
          sort: 'desc',
          questionType,
        },
      ],
      queryData: { query: { search, limit, offset, questionType } },
      placeholderData: keepPageOf(session),
    });
  };

  /**
   * Deletes a Quiz Bank question by UUID. Invalidates the `questionKey`
   * cache on success so any open search lists refetch. Throws on a
   * non-204 response so callers can surface the failure to the user.
   */
  const deleteQuestion = async (uuid: string) => {
    const { status } = await client.deleteQuestion.mutate({
      params: { uuid },
    });
    if (status !== 204) throw Error('Error deleting');
    await queryClient.invalidateQueries({ queryKey: [questionKey] });
  };

  /**
   * Creates a new Quiz Bank question. Flattens a `QuizQuestion`
   * (`typeAttributes`, `options`, `matching`, etc.) onto the wire shape
   * the Quiz Bank contract expects, and stamps the request with
   * `currentQuizBankApiVersion` so the server can route by version.
   */
  const createQuestion = async (
    isPublic: boolean,
    tags: string[],
    question: QuizQuestion,
  ) => {
    return await client.createQuestion.mutate({
      body: {
        publicQuestion: isPublic,
        questionType: question.type,
        question: question.question,
        cmi5QuestionId: question.cmi5QuestionId,
        correctAnswer: question.typeAttributes.correctAnswer,
        grading: question.typeAttributes.grading,
        options: question.typeAttributes.options ?? undefined,
        matching: question.typeAttributes.matching ?? undefined,
        shuffleAnswers: question.typeAttributes.shuffleAnswers ?? undefined,
        rc5QuizBankApiVersion: currentQuizBankApiVersion,
        tags,
      },
    });
  };

  return {
    searchQuestions,
    deleteQuestion,
    createQuestion,
    isQuizBankEnabled: enabled,
  };
}
