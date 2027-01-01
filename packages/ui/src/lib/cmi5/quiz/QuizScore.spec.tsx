import { createTheme, ThemeProvider } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import {
  QuizContentSchemaZod,
  QuestionGrading,
  QuestionResponse,
  QuizCompletionEnum,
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

  it('draws only the earned score over the track', () => {
    render(<QuizScore quiz={{ ...quiz, passingScore: 80 }} score={0} />);
    expect(
      screen
        .getAllByRole('progressbar', { hidden: true })
        .map((ring) => ring.getAttribute('aria-valuenow')),
    ).toEqual(['100']);
    expect(screen.getByText('Required score: 80%')).toBeTruthy();
  });

  it('shows no result for a quiz without a passing mark', () => {
    const { passingScore: _, ...unmarked } = quiz;
    render(<QuizScore quiz={unmarked as QuizContent} score={50} />);

    expect(screen.queryByRole('status')).toBeNull();
  });

  it('shows no pass mark when every answer is accepted', () => {
    const question = {
      cmi5QuestionId: 'view',
      question: 'What did you see?',
      type: QuestionResponse.FreeResponse,
      typeAttributes: { grading: QuestionGrading.None, correctAnswer: '' },
    };
    render(<QuizScore quiz={{ ...quiz, questions: [question] }} score={100} />);

    expect(screen.queryByText(/Required score/)).toBeNull();
    expect(screen.queryByText(/Your score/)).toBeNull();
  });
});
it.each([
  [QuizCompletionEnum.Attempted, 100, false],
  [QuizCompletionEnum.Attempted, 30, false],
  [QuizCompletionEnum.Passed, 30, true],
  [QuizCompletionEnum.Passed, 100, false],
] as const)(
  'only warns about a missed threshold for %s at %s percent',
  (completionRequired, score, warn) => {
    const theme = createTheme();
    const probe = document.createElement('span');
    probe.style.color = theme.palette.warning.main;
    const graded = { ...quiz, completionRequired, passingScore: 75 };
    render(
      <ThemeProvider theme={theme}>
        <QuizScore quiz={graded} score={score} />
      </ThemeProvider>,
    );
    expect(
      getComputedStyle(screen.getByText(/Your score/)).color ===
        probe.style.color,
    ).toBe(warn);
  },
);
