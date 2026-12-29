import { render, screen } from '@testing-library/react';
import {
  QuizContentSchemaZod,
  type QuizContent,
} from '@rapid-cmi5/cmi5-build-common';
import { QuizScore } from './QuizScore';

const quiz: QuizContent = QuizContentSchemaZod.parse({
  cmi5QuizId: 'lakes',
  title: 'Lakes',
  completionRequired: 'passed',
  moveOnCriteria: 'passed',
  passingScore: 0,
  questions: [],
});

describe('QuizScore', () => {
  it.each([0, 50])('passes a score of %d with a passing mark of 0', (score) => {
    const { container } = render(<QuizScore quiz={quiz} score={score} />);

    expect(screen.getByRole('status').textContent).toBe('Passed');
    expect(container.textContent).toBe(
      `PassedRequired score: 0%Your score: ${score}%`,
    );
  });

  it('shows no result for a quiz without a passing mark', () => {
    const { passingScore: _, ...unmarked } = quiz;
    render(<QuizScore quiz={unmarked as QuizContent} score={50} />);

    expect(screen.queryByRole('status')).toBeNull();
  });
});
