import {
  decomposeColor,
  getContrastRatio,
  Theme,
  ThemeProvider,
} from '@mui/material/styles';
import {
  CTFContent,
  CTFContentSchema,
  QuizCompletionEnum,
} from '@rapid-cmi5/cmi5-build-common';
import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ComponentProps } from 'react';
import { Provider } from 'react-redux';
import { lightTheme } from '../../styles/muiTheme';
import { darkTheme } from '../../styles/muiThemeDark';
import { AuCTF } from './CTF';
import { ctfReducer } from './ctfReducer';

// The effect draws on a canvas, which jsdom does not have.
jest.mock('./FlagEffect', () => ({
  FlagEffect: ({ isSuccess = true }: { isSuccess?: boolean }) =>
    isSuccess ? 'Right' : 'Wrong',
}));

jest.mock('../../utility/useToaster', () => ({ useToaster: () => jest.fn() }));

const question = (id: string, text: string) => ({
  cmi5QuestionId: id,
  question: text,
  type: 'freeResponse',
  typeAttributes: { grading: 'exact', correctAnswer: 'flag' },
});

const content: CTFContent = CTFContentSchema.parse({
  cmi5QuizId: 'ctf',
  title: 'Find the feather',
  completionRequired: 'attempted',
  moveOnCriteria: 'completed-and-passed',
  passingScore: 100,
  display: { shouldNumberQuestions: true },
  questions: [question('q1', 'First flag?'), question('q2', 'Second flag?')],
});

/** The colour seen when a fill, which may be see-through, lies on a surface. */
function over(fill: string, surface: string) {
  const [red, green, blue, opacity = 1] =
    decomposeColor(fill).values.map(Number);
  const under = decomposeColor(surface).values.map(Number);
  const mixed = [red, green, blue].map((channel, index) =>
    Math.round(channel * opacity + under[index] * (1 - opacity)),
  );
  return `rgb(${mixed.join(', ')})`;
}

const readableOn = (surface: string, text: HTMLElement) =>
  getContrastRatio(getComputedStyle(text).color, surface);

const renderCTF = (
  theme: Theme = lightTheme,
  shown = content,
  auProps: ComponentProps<typeof AuCTF>['auProps'] = {},
) =>
  render(
    <Provider store={configureStore({ reducer: { auCTF: ctfReducer } })}>
      <ThemeProvider theme={theme}>
        <AuCTF auProps={{ activeTab: 0, ...auProps }} content={shown} />
      </ThemeProvider>
    </Provider>,
  );

/** Types into the answer field, which stays the same element for every question. */
function typeAnswer(value: string) {
  const field = screen.getByRole<HTMLTextAreaElement>('textbox');
  field.focus();
  fireEvent.change(field, { target: { value } });
  return field;
}

describe('AuCTF', () => {
  it('reopens a lower hand in without reporting the corrected flags on load', async () => {
    const submitScore = jest.fn();
    const setActivityCache = jest.fn();
    renderCTF(lightTheme, content, {
      submitScore,
      setActivityCache,
      getActivityCache: async () => ({
        ctfId: 'ctf',
        slideNumber: 0,
        currentQuestion: 0,
        answers: { 0: 'flag', 1: 'flag' },
        grades: { 0: 1, 1: 1 } as const,
        score: 50,
        submitted: true,
      }),
    });
    const handIn = () =>
      screen.getByRole<HTMLButtonElement>('button', {
        name: 'Hand in',
      });
    await waitFor(() => expect(handIn().disabled).toBe(false));
    expect(submitScore).not.toHaveBeenCalled();
    expect(setActivityCache).not.toHaveBeenCalled();
    fireEvent.click(handIn());
    expect(submitScore).toHaveBeenCalledTimes(1);
    expect(handIn().disabled).toBe(true);
  });

  it('allows another hand in only after changing an answer', () => {
    const submitScore = jest.fn();
    renderCTF(
      lightTheme,
      { ...content, questions: [content.questions[0]] },
      { submitScore },
    );
    const handIn = () => screen.getByRole('button', { name: 'Hand in' });
    for (const answer of ['wrong', 'again', 'flag']) {
      fireEvent.keyDown(typeAnswer(answer), { key: 'Enter', keyCode: 13 });
      fireEvent.click(handIn());
      fireEvent.click(handIn());
    }
    expect(
      submitScore.mock.calls.map(([attempt]) => attempt.scoreData.allAnswers),
    ).toEqual([['wrong'], ['again'], ['flag']]);
  });

  it.each(['', '  \n '])('leaves a blank answer ungraded for %j', (value) => {
    renderCTF(lightTheme, { ...content, questions: [content.questions[0]] });
    const field = typeAnswer(value);
    const score = screen.getByRole<HTMLButtonElement>('button', {
      name: 'Check answer',
    });
    expect(score.disabled).toBe(true);
    fireEvent.keyDown(field, { key: 'Enter', keyCode: 13 });
    expect(screen.queryByText('Wrong')).toBeNull();
    expect(
      screen.getByRole<HTMLButtonElement>('button', { name: 'Hand in' })
        .disabled,
    ).toBe(true);
    typeAnswer('0');
    fireEvent.click(score);
    expect(screen.getByText('Wrong')).toBeTruthy();
  });

  it.each<[string, Theme]>([
    ['light', lightTheme],
    ['dark', darkTheme],
  ])('keeps the selected question readable in %s mode', (_, theme) => {
    renderCTF(theme);

    const title = screen.getByText('First flag?', { selector: 'label' });
    const field = screen.getByRole('textbox');
    expect(title.closest('label')?.htmlFor).toBe(field.id);
    const tile = screen.getByRole('button', { pressed: true });
    expect(tile.textContent).toContain('Question 1');
    const fill = over(
      getComputedStyle(tile).backgroundColor,
      theme.palette.background.paper,
    );

    expect(
      readableOn(theme.palette.background.paper, title),
    ).toBeGreaterThanOrEqual(4.5);
    expect(
      readableOn(fill, screen.getByText('Question 1', { exact: true })),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it.each([
    ['during the composition', { isComposing: true, keyCode: 13 }, true],
    ['that Safari sends after it', { isComposing: false, keyCode: 229 }, false],
  ])(
    'keeps composed text on the Enter %s',
    (_, inputMethodKey, keepsDefault) => {
      renderCTF();
      const field = typeAnswer('flag');

      // The browser would add a line break for the late Enter, which jsdom does not do.
      expect(
        fireEvent.keyDown(field, { key: 'Enter', ...inputMethodKey }),
      ).toBe(keepsDefault);
      expect(field.value).toBe('flag');
      expect(screen.queryByText('0 of 2 checked')).not.toBeNull();

      fireEvent.keyDown(field, { key: 'Enter', keyCode: 13 });

      expect(field.value).toBe('');
      expect(screen.queryByText('1 of 2 checked')).not.toBeNull();
      expect(screen.getAllByText('Right')).toHaveLength(1);
    },
  );

  it.each([
    ['ArrowDown', 'First flag?'],
    ['ArrowRight', 'First flag?'],
    ['ArrowUp', 'Second flag?'],
    ['ArrowLeft', 'Second flag?'],
  ])('leaves a question on %s only without a composition', (key, start) => {
    renderCTF();
    fireEvent.click(screen.getByRole('button', { name: new RegExp(start) }));
    const field = typeAnswer('flag');

    expect(fireEvent.keyDown(field, { key, isComposing: true })).toBe(true);
    expect(field.value).toBe('flag');

    fireEvent.keyDown(field, { key });

    expect(field.value).toBe('');
  });

  it.each([
    ['0 passes 0%', 0, 0, '0%', 'Passed', [true]],
    ['70, when it has none, passes 75%', undefined, 3, '70%', 'Passed', [true]],
    [
      '70, when it has none, fails 50%',
      undefined,
      2,
      '70%',
      'Not passed yet',
      [],
    ],
  ])(
    'with a passing mark of %s',
    (_, passingScore, rightAnswers, shownMark, result, expectedProgress) => {
      const progress: boolean[] = [];
      const questions = [1, 2, 3, 4].map((number) =>
        question(`q${number}`, `Flag ${number}?`),
      );
      renderCTF(
        lightTheme,
        {
          ...content,
          questions,
          completionRequired: QuizCompletionEnum.Passed,
          passingScore,
        } as CTFContent,
        { setProgress: (isDone: boolean) => progress.push(isDone) },
      );
      for (let index = 0; index < questions.length; index++) {
        const field = typeAnswer(index < rightAnswers ? 'flag' : 'wrong');
        fireEvent.keyDown(field, { key: 'Enter', keyCode: 13 });
      }

      expect(screen.queryByText(result)).not.toBeNull();
      fireEvent.mouseEnter(screen.getByTestId('InfoIcon'));
      expect(
        screen.queryByText(
          `A score of ${shownMark} is required to pass this activity`,
        ),
      ).not.toBeNull();
      fireEvent.click(screen.getByRole('button', { name: 'Hand in' }));
      expect(progress).toEqual(expectedProgress);
    },
  );
});
