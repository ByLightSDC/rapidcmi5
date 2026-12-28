import { cleanup, render, screen } from '@testing-library/react';
import type { QuizQuestion } from '@rapid-cmi5/cmi5-build-common';
import { calculateQuizGrade } from './hooks/useQuizGrader';
import TrueFalse from './QuestionTypes/TrueFalse/TrueFalse';

/** A true or false question as a slide can hold it, without a usable answer. */
const stored = (grading: string, correctAnswer?: string): QuizQuestion =>
  JSON.parse(
    JSON.stringify({
      question: 'The lake is deep.',
      type: 'trueFalse',
      cmi5QuestionId: 'deep',
      typeAttributes: { grading, correctAnswer },
    }),
  );

describe('a true or false question without a correct answer', () => {
  afterEach(cleanup);

  it.each([[undefined], [''], ['maybe']])(
    'counts either pick as wrong when %j is stored',
    (correctAnswer) => {
      const question = stored('exact', correctAnswer);
      for (const pick of ['true', 'false']) {
        expect(calculateQuizGrade([question], [pick])).toEqual({
          grades: [false],
          score: 0,
        });
      }
    },
  );

  it('counts either pick as right when the question is not graded', () => {
    for (const pick of ['true', 'false']) {
      expect(calculateQuizGrade([stored('none')], [pick])).toEqual({
        grades: [true],
        score: 100,
      });
    }
  });

  it('names no usable answer in the review', () => {
    const { typeAttributes } = stored('exact');
    render(
      <TrueFalse
        handlePickAnswer={() => undefined}
        currentQuestion={0}
        currentAnswer="true"
        correctAnswer={String(typeAttributes.correctAnswer)}
        isCorrect={false}
        isGraded
      />,
    );
    expect(screen.getByText('The Correct Answer is undefined')).toBeTruthy();
  });
});
