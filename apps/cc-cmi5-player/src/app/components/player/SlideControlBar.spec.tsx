import { ComponentProps } from 'react';
import { createTheme, Theme, ThemeProvider } from '@mui/material/styles';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { SlideControlBar } from '@rapid-cmi5/ui/reader';

jest.mock(
  '@rapid-cmi5/ui',
  () => jest.requireActual('../testSupport/controls').controls,
);

const theme = createTheme({}, {
  button: { iconColor: '#000000', gradient: '' },
} satisfies Partial<Theme>);
const noop = () => undefined;
const getElementById = document.getElementById;

function open(props: Partial<ComponentProps<typeof SlideControlBar>> = {}) {
  render(
    <ThemeProvider theme={theme}>
      <main id="main-content" tabIndex={-1} />
      <SlideControlBar
        canGoPrevious
        canGoNext
        onPrevious={noop}
        onNext={noop}
        hasAnimations
        isPaused={false}
        isComplete={false}
        onTogglePause={noop}
        onReplay={noop}
        {...props}
      />
    </ThemeProvider>,
  );
}

const names = () =>
  screen.getAllByRole('button').map((one) => one.getAttribute('aria-label'));
const focused = () => document.activeElement?.getAttribute('aria-label');
const press = (key: string) =>
  fireEvent.keyDown(document.activeElement ?? document.body, { key });

beforeEach(() => {
  // The test setup of the player replaces this function.
  document.getElementById = (id) => document.querySelector(`#${id}`);
});

afterEach(() => {
  cleanup();
  document.getElementById = getElementById;
});

describe('the slide controls', () => {
  it('stand in the order previous, animation, next', () => {
    open();

    expect(names()).toEqual([
      'Previous slide',
      'Pause animations',
      'Next Slide',
    ]);
  });

  it('are one Tab stop, and the arrow keys go round', () => {
    open();
    const stops = screen
      .getAllByRole('button')
      .filter(({ tabIndex }) => tabIndex === 0);
    expect(stops).toHaveLength(1);

    stops[0].focus();
    press('ArrowRight');
    expect(focused()).toBe('Pause animations');
    press('End');
    expect(focused()).toBe('Next Slide');
    press('ArrowRight');
    expect(focused()).toBe('Previous slide');
    press('ArrowLeft');
    expect(focused()).toBe('Next Slide');
  });

  it('step over a button that cannot be used', () => {
    open({ canGoPrevious: false, hasAnimations: false });

    screen.getByRole('button', { name: 'Next Slide' }).focus();
    press('ArrowRight');
    expect(focused()).toBe('Next Slide');
    press('Home');
    expect(focused()).toBe('Next Slide');
  });

  it('give the focus back to the slide with Escape', () => {
    open();

    screen.getByRole('button', { name: 'Next Slide' }).focus();
    press('Escape');
    expect(document.activeElement).toBe(screen.getByRole('main'));
  });
});
