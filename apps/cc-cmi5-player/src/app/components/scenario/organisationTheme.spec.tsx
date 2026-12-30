import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ComponentProps, ReactElement } from 'react';
import { Provider } from 'react-redux';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import { Theme, ThemeProvider } from '@mui/material/styles';
import { deepmerge } from '@mui/utils';
import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen } from '@testing-library/react';
import { Rc5Theme } from '@rapid-cmi5/cmi5-build-common';
import {
  ButtonMainUi,
  ButtonSelectUi,
  CoursePresentationProvider,
  darkTheme,
  lightTheme,
  OverflowTypography,
  productTokens,
} from '@rapid-cmi5/ui';
import auReducer, { initialState } from '../../redux/auReducer';
import ConnectionAttemptDisplay from './console/ConnectionAttemptDisplay';
import ConsoleButton from './console/ConsoleButton';
import ScenarioConsoles from './ScenarioConsoles';

// The package entry loads every editor plugin, which Jest cannot parse. The
// controls, the themes and the way they are merged are the real ones.
jest.mock('@rapid-cmi5/ui', () => {
  const lib = '../../../../../../packages/ui/src/lib';
  const { ButtonMainUi, ButtonMinorUi, ButtonSelectUi } = jest.requireActual(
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
    ButtonSelectUi,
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
  ScenarioUpdatesContext: jest.requireActual('react').createContext({
    scenarioId: 'scenario',
    getUpdates: () => ({}),
    loads: {},
  }),
}));
jest.mock('./console/ConsoleContext', () => ({
  ConsoleContext: jest
    .requireActual('react')
    .createContext({ connected: new Set() }),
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

// The course themes are not part of the public entry, so they come from their file.
const { courseDarkTheme, courseLightTheme } = jest.requireActual<
  Record<'courseDarkTheme' | 'courseLightTheme', Theme>
>('../../../../../../packages/ui/src/lib/styles/theme/courseThemes');

const { hoverOver, parseColour, surfacesBehind, textColour, textContrast } =
  jest.requireActual<{
    hoverOver: (element: Element) => void;
    parseColour: (value: string) => number[];
    surfacesBehind: (element: Element, page: string) => number[][];
    textColour: (element: Element) => number[];
    textContrast: (element: Element, page: string) => number;
  }>('../../../../../../packages/ui/src/test/paintedColours');

const { locations }: { locations: { config: { THEME?: Rc5Theme } }[] } =
  JSON.parse(readFileSync(path.join(__dirname, '../../../cfg.json'), 'utf8'));
const organisation = locations.find(({ config }) => config.THEME?.light)?.config
  .THEME;

// The two themes that CoursePresentationProvider starts a course from.
const bases: [string, 'light' | 'dark', Theme][] = [
  ['course light', 'light', courseLightTheme],
  ['course dark', 'dark', courseDarkTheme],
];
const allBases: typeof bases = [
  ...bases,
  // The shared themes, which the course themes build on.
  ['shared light', 'light', lightTheme],
  ['shared dark', 'dark', darkTheme],
];

const readyConsole: ComponentProps<typeof ConsoleButton>['rangeOSConsole'] = {
  details: { connectionId: 'one', connectionType: 'c' },
  protocol: 'SSH',
  url: 'console',
};
/** Opening a machine is the main action. The others are drawn like Try again. */
const consoleAction = (
  kind: 'main' | 'minor',
  place: ComponentProps<typeof ConsoleButton>['place'] = 'closed',
) => (
  <ConsoleButton
    addConsoleWindow={jest.fn()}
    closeConsole={jest.fn()}
    isConsoleReady={() => true}
    machine={kind}
    place={place}
    rangeOSConsole={
      kind === 'main'
        ? readyConsole
        : { ...readyConsole, rangeContainer: { name: kind } }
    }
  />
);

/** Draws the console action of a scenario and both of its Try again actions. */
function showActions(
  mode: 'light' | 'dark',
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
      orgTheme={{ light: overrides, dark: overrides }}
    >
      <Provider store={store}>
        <ScenarioConsoles
          auProps={{}}
          content={{ name: 'Lab', uuid: 'lab' }}
          innerSx={card}
        />
      </Provider>
      <Box sx={card}>
        {consoleAction('minor')}
        {consoleAction('main')}
      </Box>
    </CoursePresentationProvider>,
  );
  const minor = [
    ...screen.getAllByRole('button', { name: 'Try again' }),
    screen.getByRole('button', { name: 'Open console SSH, minor' }),
  ];
  expect(minor).toHaveLength(3);
  const main = screen.getByRole('button', { name: 'Open console SSH, main' });
  return { minor, all: [...minor, main] };
}

const primary = (main: string) => ({ palette: { primary: { main } } });
const card = (backgroundColor: string) => ({ activity: { backgroundColor } });
// A course can still ask for the dark card that the shared themes have in both modes.
const sharedCard = lightTheme.activity.backgroundColor;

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
    [sharedCard, sharedCard],
  ])('keeps the actions readable on "%s"', (backgroundColor, painted) => {
    showActions(mode, card(backgroundColor), painted).all.forEach((action) => {
      const page = base.palette.background.default;
      expect(textContrast(action, page)).toBeGreaterThanOrEqual(4.5);
      hoverOver(action);
      expect(textContrast(action, page)).toBeGreaterThanOrEqual(4.5);
    });
  });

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
    showActions(mode, overrides, '#808080').minor.forEach((action) =>
      expect(textColour(action)).toEqual(
        parseColour(base.breadcrumbs.underline ?? ''),
      ),
    );
  });
});

describe.each(allBases)('a named shade over the %s theme', (_, _mode, base) => {
  it('draws a console action with a named primary shade', () => {
    // The alert around Try again cannot take such a shade, so it is left out.
    const theme = deepmerge(base, {
      ...card('#808080'),
      palette: { primary: { light: 'red' } },
    });
    render(
      <ThemeProvider theme={theme}>{consoleAction('minor')}</ThemeProvider>,
    );
    expect(textColour(screen.getByRole('button'))).toEqual(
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
        <CoursePresentationProvider themeMode={mode} orgTheme={orgTheme}>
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

    it.each([
      ['Open console SSH, main', consoleAction('main')],
      ['Open console SSH, minor', consoleAction('minor')],
      ['Show console SSH, main', consoleAction('main', 'hidden')],
      ['Close console SSH, main', consoleAction('main', 'inSight')],
    ])('keeps %s readable', (name, action) => {
      show(<Box sx={card}>{action}</Box>);
      expectReadable(screen.getByRole('button', { name }));
    });

    it('keeps both Try again actions readable', () => {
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
      const actions = screen.getAllByRole('button', { name: 'Try again' });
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

const filled: [string, (disabled: boolean) => ReactElement][] = [
  ['main', (disabled) => <ButtonMainUi disabled={disabled}>Go</ButtonMainUi>],
  [
    'select',
    (disabled) => <ButtonSelectUi disabled={disabled}>Go</ButtonSelectUi>,
  ],
  [
    'plain',
    (disabled) => (
      <Button variant="contained" disabled={disabled}>
        Go
      </Button>
    ),
  ],
];

describe.each(allBases)('filled buttons on the %s theme', (_, mode, base) => {
  const page = base.palette.background.default;
  const drawn = (ui: ReactElement, overrides: object) => {
    render(
      <ThemeProvider theme={deepmerge(base, overrides)}>
        <Box sx={{ backgroundColor: 'background.default' }}>{ui}</Box>
      </ThemeProvider>,
    );
    return screen.getByText('Go');
  };
  const expectReadable = (button: Element) =>
    expect(textContrast(button, page)).toBeGreaterThanOrEqual(4.5);

  describe.each(filled)('the %s button', (kind, ui) => {
    it('keeps the colour of the bundled organisation, readable at rest and on hover', () => {
      const theme: Theme = deepmerge(base, organisation?.[mode]);
      const button = drawn(ui(false), organisation?.[mode]);
      const stops = theme.button.gradient?.match(/#[0-9a-f]{6}/gi) ?? [];
      expect(stops).toHaveLength(2);
      expect(surfacesBehind(button, page)).toEqual(stops.map(parseColour));
      expectReadable(button);

      hoverOver(button);
      expect(surfacesBehind(button, page)).toEqual([
        parseColour(theme.palette.primary.main),
      ]);
      expectReadable(button);
    });

    it('is readable and not in the organisation colour while disabled', () => {
      const theme: Theme = deepmerge(base, organisation?.[mode]);
      const button = drawn(ui(true), organisation?.[mode]);
      expect(button).toHaveProperty('disabled', true);
      expect(surfacesBehind(button, page)).not.toContainEqual(
        parseColour(theme.palette.primary.main),
      );
      // MUI draws the label of its own disabled button, which this theme leaves alone.
      if (kind !== 'plain') expectReadable(button);
    });

    it.each<[string, object, string[]]>([
      [
        'a light gradient',
        { button: { gradient: 'linear-gradient(90deg, #ffe082, #ffca28)' } },
        ['#ffe082', '#ffca28'],
      ],
      [
        'a gradient in other notations',
        {
          button: {
            gradient:
              'radial-gradient(circle at 20% 30%, rgb(20, 60, 20) 0%, rgb(10, 40, 10) 70%)',
          },
        },
        ['rgb(20, 60, 20)', 'rgb(10, 40, 10)'],
      ],
      ['a solid colour', { button: { gradient: '#7a1fa2' } }, ['#7a1fa2']],
      ['a primary colour alone', primary('#7a1fa2'), ['#7a1fa2']],
      [
        'an empty gradient',
        { ...primary('#7a1fa2'), button: { gradient: '' } },
        ['#7a1fa2'],
      ],
      [
        'a transparent gradient',
        { ...primary('#7a1fa2'), button: { gradient: 'transparent' } },
        ['#7a1fa2'],
      ],
    ])('takes %s from a theme and stays readable', (_case, theme, fill) => {
      const button = drawn(ui(false), theme);
      expect(surfacesBehind(button, page)).toEqual(fill.map(parseColour));
      expectReadable(button);
      hoverOver(button);
      expectReadable(button);
    });

    it.each([
      'linear-gradient(red, #94041f)',
      'linear-gradient(rgba(228, 0, 43, 0.5), #94041f)',
      'var(--fill)',
      'url(fill.png)',
      'no colour',
      'a'.repeat(5000),
    ])('draws with the usual label on "%.40s"', (gradient) => {
      const button = drawn(ui(false), { button: { gradient } });
      expect(textColour(button)).toEqual(
        parseColour(productTokens.accent[mode].onFill),
      );
    });
  });
});
