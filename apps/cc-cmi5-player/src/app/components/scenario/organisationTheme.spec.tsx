import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ReactElement } from 'react';
import { Provider } from 'react-redux';
import Box from '@mui/material/Box';
import { Theme, ThemeProvider } from '@mui/material/styles';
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

const { hoverOver, parseColour, textColour, textContrast } =
  jest.requireActual<{
    hoverOver: (element: Element) => void;
    parseColour: (value: string) => number[];
    textColour: (element: Element) => number[];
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

const consoleAction = (
  <ConsoleButton
    addConsoleWindow={jest.fn()}
    isConsoleReady={() => true}
    rangeOSConsole={{ protocol: 'ssh', url: 'console' }}
  />
);

/** Draws the console action of a scenario and both of its Try Again actions. */
function showActions(
  mode: 'light' | 'dark',
  base: Theme,
  overrides: object,
  painted: string,
) {
  const store = configureStore({
    reducer: { au: auReducer },
    preloadedState: {
      au: { ...initialState, rangeConsoleDataError: 'No credentials' },
    },
  });
  const card = { backgroundColor: painted };
  render(
    <CoursePresentationProvider
      themeMode={mode}
      baseLightTheme={base}
      baseDarkTheme={base}
      orgTheme={{ light: overrides, dark: overrides }}
    >
      <Provider store={store}>
        <ScenarioConsoles
          auProps={{}}
          content={{ name: 'Lab', uuid: 'lab' }}
          innerSx={card}
        />
      </Provider>
      <Box sx={card}>{consoleAction}</Box>
    </CoursePresentationProvider>,
  );
  const actions = screen.getAllByRole('button', { name: /^(Try Again|ssh)$/ });
  expect(actions).toHaveLength(3);
  return actions;
}

// A theme can hold any text as a colour, because nothing checks its values.
describe.each(bases)('a card colour set over the %s theme', (_, mode, base) => {
  it.each([
    ['', 'transparent'],
    ['transparent', 'transparent'],
    ['rgba(255, 255, 255, 0.05)', 'rgba(255, 255, 255, 0.05)'],
    ['#ffffff0d', '#ffffff0d'],
    ['rgba(0, 0, 0, 0.4)', 'rgba(0, 0, 0, 0.4)'],
    ['hsla(0, 0%, 100%, 0.05)', 'rgba(255, 255, 255, 0.05)'],
    ['hsl(0, 0%, 10%)', '#1a1a1a'],
    ['#777777', '#777777'],
    ['#808080', '#808080'],
    ['#949494', '#949494'],
  ])('keeps the actions readable on "%s"', (backgroundColor, painted) => {
    const overrides = { activity: { backgroundColor } };
    showActions(mode, base, overrides, painted).forEach((action) => {
      const page = base.palette.background.default;
      expect(textContrast(action, page)).toBeGreaterThanOrEqual(4.5);
      hoverOver(action);
      expect(textContrast(action, page)).toBeGreaterThanOrEqual(4.5);
    });
  });

  const card = (backgroundColor: string) => ({ activity: { backgroundColor } });
  it.each<[string, object]>([
    ['a named card', card('black')],
    ['a card from a variable', card('var(--card)')],
    ['a card in the space notation', card('rgb(255 255 255 / 5%)')],
    ['a card in percentages', card('rgb(10%, 10%, 10%)')],
    ['a card in another colour space', card('color(srgb 0.1 0.1 0.1)')],
    ['a card that is no colour', card('#nothex')],
    [
      'an empty card on a named page',
      { ...card(''), palette: { background: { default: 'white' } } },
    ],
  ])('draws the actions in their usual colour with %s', (_case, overrides) => {
    showActions(mode, base, overrides, '#808080').forEach((action) =>
      expect(textColour(action)).toEqual(
        parseColour(base.breadcrumbs.underline ?? ''),
      ),
    );
  });

  it('draws a console action with a named primary shade', () => {
    // The alert around Try Again cannot take such a shade, so it is left out.
    const theme = deepmerge(base, {
      ...card('#808080'),
      palette: { primary: { light: 'red' } },
    });
    render(<ThemeProvider theme={theme}>{consoleAction}</ThemeProvider>);
    expect(textColour(screen.getByRole('button', { name: 'ssh' }))).toEqual(
      parseColour(base.breadcrumbs.underline ?? ''),
    );
  });
});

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
