import '@testing-library/jest-dom';
import { ReactElement } from 'react';
import Button from '@mui/material/Button';
import IconButton from '@mui/material/IconButton';
import OutlinedInput from '@mui/material/OutlinedInput';
import { Theme, ThemeProvider, useTheme } from '@mui/material/styles';
import Tab from '@mui/material/Tab';
import Tabs from '@mui/material/Tabs';
import { render, screen } from '@testing-library/react';
import { ContentWidthEnum, Rc5Theme } from '@rapid-cmi5/cmi5-build-common';
import { lightTheme } from '../../../styles/muiTheme';
import { darkTheme } from '../../../styles/muiThemeDark';
import { ProductMode, productTokens } from '../../../styles/theme/tokens';
import {
  CoursePresentationProvider,
  useCoursePresentation,
} from './PresentationContext';

const modes: ProductMode[] = ['light', 'dark'];
const sharedThemes = { light: lightTheme, dark: darkTheme };

// The organisation sets three colours and the course replaces one of them, so
// each step of the merge leaves a value of its own to find.
const organisation: Rc5Theme = {
  contentWidth: ContentWidthEnum.Large,
  playerTitle: 'Organisation',
  logo: {
    light: { relativePath: './organisation-light.svg' },
    dark: { relativePath: './organisation-dark.svg' },
  },
  light: {
    palette: { primary: { main: '#A00001' }, secondary: { main: '#A00002' } },
    activity: { backgroundColor: '#A00003' },
  },
  dark: {
    palette: { primary: { main: '#D00001' }, secondary: { main: '#D00002' } },
    activity: { backgroundColor: '#D00003' },
  },
};
const course: Rc5Theme = {
  contentWidth: ContentWidthEnum.Small,
  light: { palette: { primary: { main: '#00A001' } } },
  dark: { palette: { primary: { main: '#00D001' } } },
};
const expected = {
  light: {
    organisation: ['#A00001', '#A00002', '#A00003'],
    coursePrimary: '#00A001',
    activity: productTokens.surface.light.panel,
  },
  dark: {
    organisation: ['#D00001', '#D00002', '#D00003'],
    coursePrimary: '#00D001',
    activity: productTokens.surface.dark.panel,
  },
};

/** Reads the theme and the merged course settings that a slide receives. */
function readPresentation(
  mode: ProductMode,
  themes: { orgTheme?: Rc5Theme; courseTheme?: Rc5Theme } = {},
) {
  const seen: {
    theme?: Theme;
    presentation?: ReturnType<typeof useCoursePresentation>;
  } = {};
  function Slide() {
    seen.theme = useTheme();
    seen.presentation = useCoursePresentation();
    return null;
  }
  render(
    <CoursePresentationProvider themeMode={mode} {...themes}>
      <Slide />
    </CoursePresentationProvider>,
  );
  if (!seen.theme || !seen.presentation) throw new Error('No slide was drawn.');
  return { theme: seen.theme, presentation: seen.presentation };
}

const threeColours = ({ palette, activity }: Theme) => [
  palette.primary.main,
  palette.secondary.main,
  activity.backgroundColor,
];

describe.each(modes)('CoursePresentationProvider in %s mode', (mode) => {
  const surface = productTokens.surface[mode];
  const accent = productTokens.accent[mode];

  it('starts a course from the colours that learners see', () => {
    const { theme } = readPresentation(mode);

    expect(theme.palette.mode).toBe(mode);
    expect(threeColours(theme)).toEqual([
      accent.interactive,
      accent.interactive,
      expected[mode].activity,
    ]);
    expect(theme.palette.background).toEqual({
      default: surface.canvas,
      paper: surface.panel,
    });
    expect(theme.palette.text.primary).toBe(surface.heading);
    expect(theme.palette.action.disabled).toBe(surface.muted);
    expect(theme.palette.action.disabledBackground).toBe(surface.subtle);
  });

  it('puts the organisation theme over the base', () => {
    const { theme, presentation } = readPresentation(mode, {
      orgTheme: organisation,
    });

    expect(threeColours(theme)).toEqual(expected[mode].organisation);
    expect(theme.palette.text.primary).toBe(surface.heading);
    expect(presentation.rc5Theme.contentWidth).toBe(ContentWidthEnum.Large);
    expect(presentation.logoPath).toBe(`./organisation-${mode}.svg`);
  });

  it('puts the course theme over the organisation theme and the base', () => {
    const { theme, presentation } = readPresentation(mode, {
      orgTheme: organisation,
      courseTheme: course,
    });
    const [, secondary, activity] = expected[mode].organisation;

    expect(threeColours(theme)).toEqual([
      expected[mode].coursePrimary,
      secondary,
      activity,
    ]);
    expect(theme.palette.text.primary).toBe(surface.heading);
    expect(presentation.rc5Theme.contentWidth).toBe(ContentWidthEnum.Small);
    expect(presentation.rc5Theme.playerTitle).toBe('Organisation');
    expect(presentation.logoPath).toBe(`./organisation-${mode}.svg`);
  });

  it('puts the course theme over the base when there is no organisation theme', () => {
    const { theme } = readPresentation(mode, { courseTheme: course });

    expect(threeColours(theme)).toEqual([
      expected[mode].coursePrimary,
      accent.interactive,
      expected[mode].activity,
    ]);
  });

  it('leaves the base unchanged for the next course', () => {
    const before = threeColours(readPresentation(mode).theme);
    readPresentation(mode, { orgTheme: organisation, courseTheme: course });

    expect(threeColours(readPresentation(mode).theme)).toEqual(before);
  });

  it('keeps the control sizes of the shared theme', () => {
    const controls = (
      <>
        <Button variant="contained">Button</Button>
        <IconButton aria-label="Icon button" />
        <Tabs value={0}>
          <Tab label="Tab" />
        </Tabs>
        <OutlinedInput inputProps={{ 'aria-label': 'Input' }} />
      </>
    );
    const sizes = (ui: ReactElement) => {
      const { unmount } = render(ui);
      const measured = [
        screen.getByRole('button', { name: 'Button' }),
        screen.getByRole('button', { name: 'Icon button' }),
        screen.getByRole('tab'),
        screen.getByRole('textbox'),
      ].map((control) => {
        const style = getComputedStyle(control);
        return {
          height: style.height,
          minHeight: style.minHeight,
          minWidth: style.minWidth,
          padding: style.padding,
          fontSize: style.fontSize,
        };
      });
      unmount();
      return measured;
    };

    expect(
      sizes(
        <CoursePresentationProvider themeMode={mode}>
          {controls}
        </CoursePresentationProvider>,
      ),
    ).toEqual(
      sizes(
        <ThemeProvider theme={sharedThemes[mode]}>{controls}</ThemeProvider>,
      ),
    );
  });
});
