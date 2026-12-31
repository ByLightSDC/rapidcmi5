import {
  createTheme,
  getContrastRatio,
  Theme,
  ThemeProvider,
} from '@mui/material/styles';
import { render, screen } from '@testing-library/react';
import ContentsList from './ContentsList';

jest.mock(
  '@rapid-cmi5/ui',
  () => jest.requireActual('../testSupport/controls').controls,
);

// The package entry loads every editor plugin, which Jest cannot parse. The course
// themes are the real ones.
const { courseDarkTheme, courseLightTheme } = jest.requireActual<
  Record<'courseDarkTheme' | 'courseLightTheme', Theme>
>('../../../../../../packages/ui/src/lib/styles/theme/courseThemes');

/** The colour behind an element: its own fill, or the nearest one around it. */
function fillBehind(element: Element | null): string {
  if (!element) throw new Error('Nothing behind the element has a fill.');
  const { backgroundColor } = getComputedStyle(element);
  return backgroundColor &&
    !['transparent', 'rgba(0, 0, 0, 0)'].includes(backgroundColor)
    ? backgroundColor
    : fillBehind(element.parentElement);
}

/**
 * The fill a browser paints on an element. JSDOM applies the rules in order and
 * ignores how specific they are, so the rule with the most classes is found here.
 */
function paintedFill(element: Element) {
  const fillOf = (rule: CSSStyleRule) =>
    rule.style.getPropertyValue('background-color');
  const classes = (rule: CSSStyleRule) => rule.selectorText.split('.').length;
  const isStyleRule = (rule: CSSRule): rule is CSSStyleRule =>
    'selectorText' in rule;
  const [winner] = Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .filter(isStyleRule)
    .filter((rule) => fillOf(rule) && element.matches(rule.selectorText))
    .reverse()
    .sort((a, b) => classes(b) - classes(a));
  return fillOf(winner);
}

describe.each([
  ['light', courseLightTheme],
  ['dark', courseDarkTheme],
])('the slide list in %s mode', (_, theme) => {
  it.each([42, 100])('paints the bar at %i%% with its own fill', (progress) => {
    render(
      <ThemeProvider theme={theme}>
        <ContentsList
          lessonTitle="Lakes"
          slides={[{ title: 'Lake Garda' }]}
          activeIndex={0}
          progress={progress}
          onSelect={() => undefined}
        />
      </ThemeProvider>,
    );

    const track = screen.getByRole('progressbar');
    const bar = track.firstElementChild;
    if (!bar) throw new Error('The progress bar is missing.');
    const fill = paintedFill(bar);

    expect(getContrastRatio(fill, theme.nav.progressBarFill)).toBe(1);
    expect(getContrastRatio(fill, fillBehind(track))).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ['the exit page', 1],
    ['a slide', 0],
  ])('keeps Exit readable on %s', (_, activeIndex) => {
    render(
      <ThemeProvider theme={theme}>
        <ContentsList
          lessonTitle="Lakes"
          slides={[{ title: 'Lake Garda' }]}
          activeIndex={activeIndex}
          progress={42}
          onSelect={() => undefined}
        />
      </ThemeProvider>,
    );

    const exit = screen.getByRole('button', { name: 'Exit lesson' });
    expect(
      getContrastRatio(getComputedStyle(exit).color, fillBehind(exit)),
    ).toBeGreaterThanOrEqual(4.5);
  });
});

it('draws every text in the colour of the list on a dark list of a light page', () => {
  const listText = 'rgb(250, 250, 250)';
  render(
    <ThemeProvider
      theme={createTheme(courseLightTheme, {
        nav: { tabPanel: '#0A0A0A', deselectedTabText: listText },
      })}
    >
      <ContentsList
        lessonTitle="Lakes"
        slides={[
          { title: 'Lake Garda' },
          { title: 'Lake Como', lockedReason: 'Pass the questions first.' },
        ]}
        activeIndex={0}
        progress={42}
        onSelect={() => undefined}
      />
    </ThemeProvider>,
  );

  for (const text of [
    screen.getByRole('heading', { name: 'Lakes' }),
    screen.getByRole('button', { name: /^Lake Como, locked/ }),
    screen.getByRole('button', { name: 'Exit lesson' }),
  ]) {
    expect(getComputedStyle(text).color).toBe(listText);
  }
});
