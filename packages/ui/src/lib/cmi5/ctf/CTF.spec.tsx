import {
  decomposeColor,
  getContrastRatio,
  Theme,
  ThemeProvider,
} from '@mui/material/styles';
import { CTFContent, CTFContentSchema } from '@rapid-cmi5/cmi5-build-common';
import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react';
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

const renderCTF = (theme: Theme = lightTheme) =>
  render(
    <Provider store={configureStore({ reducer: { auCTF: ctfReducer } })}>
      <ThemeProvider theme={theme}>
        <AuCTF auProps={{ activeTab: 0 }} content={content} />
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
  it.each<[string, Theme]>([
    ['light', lightTheme],
    ['dark', darkTheme],
  ])('keeps the selected question readable in %s mode', (_, theme) => {
    renderCTF(theme);

    const title = screen.getByText('First flag?');
    const tile = title.closest<HTMLElement>('[aria-pressed="true"]');
    if (!tile) throw new Error('The first question is not selected.');
    const fill = over(
      getComputedStyle(tile).backgroundColor,
      theme.palette.background.paper,
    );

    expect(readableOn(fill, title)).toBeGreaterThanOrEqual(4.5);
    expect(
      readableOn(fill, screen.getByText('1', { exact: true })),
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
      expect(screen.queryByText('0/2')).not.toBeNull();

      fireEvent.keyDown(field, { key: 'Enter', keyCode: 13 });

      expect(field.value).toBe('');
      expect(screen.queryByText('1/2')).not.toBeNull();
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
    fireEvent.click(screen.getByText(start));
    const field = typeAnswer('flag');

    expect(fireEvent.keyDown(field, { key, isComposing: true })).toBe(true);
    expect(field.value).toBe('flag');

    fireEvent.keyDown(field, { key });

    expect(field.value).toBe('');
  });
});
