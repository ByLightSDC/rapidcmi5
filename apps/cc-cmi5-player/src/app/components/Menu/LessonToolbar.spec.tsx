import { Theme, ThemeProvider } from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';

import { startVisit } from '../../delivery/testSupport/unitVisit';
import { store } from '../../redux/store';
import { SaveStatusAbove } from '../SaveStatus';
import LessonToolbar from './LessonToolbar';

// The package entry loads every editor plugin, which Jest cannot parse. The theme
// and the button behind it are the real ones.
jest.mock('@rapid-cmi5/ui', () => {
  const lib = '../../../../../../packages/ui/src/lib';
  return {
    ...jest.requireActual(`${lib}/styles/theme`),
    lightTheme: jest.requireActual(`${lib}/styles/muiTheme`).lightTheme,
    darkTheme: jest.requireActual(`${lib}/styles/muiThemeDark`).darkTheme,
    ButtonMainUi: jest.requireActual(`${lib}/utility/buttons`).ButtonMainUi,
    config: {},
    commonAppReducer: (state = {}) => state,
    ctfReducer: (state = {}) => state,
    themeColor: () => 'light',
  };
});

// The course themes are not part of the public entry, so they come from their file.
const { courseLightTheme } = jest.requireActual<{ courseLightTheme: Theme }>(
  '../../../../../../packages/ui/src/lib/styles/theme/courseThemes',
);

const notSaved =
  'Progress not confirmed. You may have to repeat your last steps.';
const noop = () => undefined;

// The frame of the player shows the save status in its own place. MenuLayout.spec.tsx
// says what it tells the learner.
it('repeats the notice above the slide list for the eye only', async () => {
  const visit = startVisit();
  render(
    <Provider store={store}>
      <ThemeProvider theme={courseLightTheme}>
        <LessonToolbar
          isMenuDrawerOpen={false}
          isSplitPanelShown={false}
          onDrawerOpen={noop}
          onDrawerClose={noop}
          onSplitOn={noop}
          onSplitOff={noop}
        />
        <SaveStatusAbove place="list" />
      </ThemeProvider>
    </Provider>,
  );
  const region = () => screen.getByRole('status');
  const copy = () => screen.queryByTestId('save-status-above-list');
  await visit.openUnit();
  expect(copy()).toBeNull();

  visit.lms.answerAll('save', 503);
  await visit.finishSlide(1);
  expect(region().textContent).toBe(notSaved);
  expect(copy()?.textContent).toBe(notSaved);
  expect(copy()?.getAttribute('aria-hidden')).toBe('true');
  expect(screen.getAllByRole('status')).toEqual([region()]);
  await visit.end();
});
