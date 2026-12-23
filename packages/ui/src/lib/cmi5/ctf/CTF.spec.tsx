import {
  decomposeColor,
  getContrastRatio,
  Theme,
  ThemeProvider,
} from '@mui/material/styles';
import { CTFContent, CTFContentSchema } from '@rapid-cmi5/cmi5-build-common';
import { configureStore } from '@reduxjs/toolkit';
import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';
import { lightTheme } from '../../styles/muiTheme';
import { darkTheme } from '../../styles/muiThemeDark';
import { AuCTF } from './CTF';
import { ctfReducer } from './ctfReducer';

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

describe('AuCTF', () => {
  it.each<[string, Theme]>([
    ['light', lightTheme],
    ['dark', darkTheme],
  ])('keeps the selected question readable in %s mode', (_, theme) => {
    render(
      <Provider store={configureStore({ reducer: { auCTF: ctfReducer } })}>
        <ThemeProvider theme={theme}>
          <AuCTF auProps={{ activeTab: 0 }} content={content} />
        </ThemeProvider>
      </Provider>,
    );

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
});
