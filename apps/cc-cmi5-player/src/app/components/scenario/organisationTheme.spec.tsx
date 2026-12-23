import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ReactElement } from 'react';
import { Provider } from 'react-redux';
import Box from '@mui/material/Box';
import { Theme } from '@mui/material/styles';
import { deepmerge } from '@mui/utils';
import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react';
import { Rc5Theme } from '@rapid-cmi5/cmi5-build-common';
import {
  CoursePresentationProvider,
  darkTheme,
  lightTheme,
  OverflowTypography,
} from '@rapid-cmi5/ui';
import auReducer, { initialState } from '../../redux/auReducer';
import { playerDarkTheme, playerLightTheme } from '../../styles/playerTheme';
import ConnectionAttemptDisplay from './console/ConnectionAttemptDisplay';
import ConsoleButton from './console/ConsoleButton';
import ScenarioConsoles from './ScenarioConsoles';

// The package entry loads every editor plugin, which Jest cannot parse. The
// controls, the themes and the way they are merged are the real ones.
jest.mock('@rapid-cmi5/ui', () => {
  const lib = '../../../../../../packages/ui/src/lib';
  const { ButtonMainUi, ButtonMinorUi } = jest.requireActual(
    `${lib}/utility/buttons`,
  );
  return {
    ...jest.requireActual(`${lib}/cmi5/mdx/contexts/PresentationContext`),
    ...jest.requireActual(`${lib}/data-display/OverflowTypography`),
    ...jest.requireActual(`${lib}/styles/theme`),
    lightTheme: jest.requireActual(`${lib}/styles/muiTheme`).lightTheme,
    darkTheme: jest.requireActual(`${lib}/styles/muiThemeDark`).darkTheme,
    ButtonMainUi,
    ButtonMinorUi,
    config: {},
    maxFormWidths: {},
    useLessonThemeStyles: () => ({}),
  };
});
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({}));
jest.mock('@rapid-cmi5/range-data-access', () => ({ Topic: {} }));
jest.mock('@rapid-cmi5/range-api-client', () => ({}));

// These modules pull in the whole player and draw none of the checked controls.
jest.mock('../../hooks/useCMI5Session', () => ({ numRetries: 3 }));
jest.mock('./ScenarioUpdatesContext', () => ({
  ScenarioUpdatesContext: jest
    .requireActual('react')
    .createContext({ scenarioId: 'scenario', getUpdates: () => ({}) }),
}));
jest.mock('./console/ConsoleContext', () => ({
  ScenarioActivityIdContext: jest.requireActual('react').createContext(''),
}));
jest.mock('./ScenarioAccessAlert', () => () => null);
jest.mock('./list-views/RangeResources', () => () => null);
jest.mock('./ScenarioProgress', () => () => null);
jest.mock('./TimeClock', () => () => null);
jest.mock('./IndividualGraders', () => ({
  useIndividualGraders: () => ({ autoGraders: [], agsError: 'No graders' }),
}));
jest.mock('./hooks/useAutoGraderProgress', () => ({
  scenarioActivityId: () => '',
  useScenarioScore: jest.fn(),
}));

const { hoverOver, textContrast } = jest.requireActual<{
  hoverOver: (element: Element) => void;
  textContrast: (element: Element, page: string) => number;
}>('../../../../../../packages/ui/src/lib/accessibility/paintedColours');

const { locations }: { locations: { config: { THEME?: Rc5Theme } }[] } =
  JSON.parse(readFileSync(path.join(__dirname, '../../../cfg.json'), 'utf8'));
const organisation = locations.find(({ config }) => config.THEME?.light)?.config
  .THEME;

const bases: [string, 'light' | 'dark', Theme][] = [
  ['player light', 'light', playerLightTheme],
  ['player dark', 'dark', playerDarkTheme],
  // The shared themes, which a player theme may build on.
  ['shared light', 'light', lightTheme],
  ['shared dark', 'dark', darkTheme],
];

describe.each([
  ['the bundled organisation theme', organisation],
  ['no organisation theme', { light: {}, dark: {} }],
])('scenario controls with %s', (_organisation, orgTheme) => {
  describe.each(bases)('on the %s theme', (_base, mode, base) => {
    const page = base.palette.background.default;
    const { activity }: Theme = deepmerge(base, orgTheme?.[mode]);
    const card = { backgroundColor: activity.backgroundColor };
    const show = (ui: ReactElement) =>
      render(
        <CoursePresentationProvider
          themeMode={mode}
          baseLightTheme={base}
          baseDarkTheme={base}
          orgTheme={orgTheme}
        >
          {ui}
        </CoursePresentationProvider>,
      );
    const expectReadable = (element: Element) => {
      expect(textContrast(element, page)).toBeGreaterThanOrEqual(4.5);
      hoverOver(element);
      expect(textContrast(element, page)).toBeGreaterThanOrEqual(4.5);
    };

    it('has a theme to merge', () => {
      expect(orgTheme?.[mode]).toBeDefined();
    });

    it.each([false, true])(
      'keeps a console action readable (in a list: %s)',
      (isListItem) => {
        show(
          <Box sx={card}>
            <ConsoleButton
              addConsoleWindow={jest.fn()}
              isConsoleReady={() => true}
              isListItem={isListItem}
              rangeOSConsole={{ protocol: 'ssh', url: 'console' }}
            />
          </Box>,
        );
        expectReadable(screen.getByRole('button', { name: 'ssh' }));
      },
    );

    it('keeps both Try Again actions readable', () => {
      const store = configureStore({
        reducer: { au: auReducer },
        preloadedState: {
          au: { ...initialState, rangeConsoleDataError: 'No credentials' },
        },
      });
      show(
        <Provider store={store}>
          <ScenarioConsoles
            auProps={{}}
            content={{ name: 'Lab', uuid: 'lab' }}
            innerSx={card}
          />
        </Provider>,
      );
      const actions = screen.getAllByRole('button', { name: 'Try Again' });
      expect(actions).toHaveLength(2);
      actions.forEach(expectReadable);
    });

    it.each([
      ['Retry Now', 1],
      ['Retry Again', 4],
    ])('keeps %s readable in its alert', (name, attempts) => {
      show(
        <ConnectionAttemptDisplay
          isConnected={false}
          numConnectionAttempts={attempts}
          errorMsg="No connection"
          connectionFunction={jest.fn()}
        />,
      );
      expectReadable(screen.getByRole('button', { name }));
    });

    it('keeps the scenario id and its copy icon readable in the tooltip', async () => {
      show(<OverflowTypography title="Lab" uuid="4f1c" />);
      fireEvent.mouseOver(screen.getByText('Lab'));
      const icon = await screen.findByTestId('ContentCopyIcon');
      expect(
        textContrast(screen.getByText('4f1c'), page),
      ).toBeGreaterThanOrEqual(4.5);
      expectReadable(icon);
    });
  });
});
