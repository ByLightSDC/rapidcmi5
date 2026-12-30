import { ReactNode, useContext, useLayoutEffect, useState } from 'react';
import { createTheme, Theme, ThemeProvider } from '@mui/material/styles';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { createPortal } from 'react-dom';
import { FramePlacesContext, InFrame } from './FramePlaces';
import PlayerFrame, { PlayerFrameProps } from './PlayerFrame';

jest.mock(
  '@rapid-cmi5/ui',
  () => jest.requireActual('../testSupport/controls').controls,
);

const white = 'rgb(250, 250, 250)';
const plain = 'rgb(90, 90, 90)';
const paper = 'rgb(1, 2, 3)';

const themeWith = (shouldColorTabIndicator: boolean) =>
  createTheme({
    palette: {
      success: { main: 'rgb(0, 100, 0)' },
      error: { main: 'rgb(200, 0, 0)' },
      primary: { main: 'rgb(0, 0, 200)', contrastText: white },
      background: { paper },
    },
    button: { iconColor: '' },
    nav: {
      fill: '',
      icon: '',
      currentTabIndicator: '',
      deselectedTab: '',
      deselectedTabText: plain,
      deselectedTabBorder: '',
      selectedTab: '',
      selectedTabBorder: '',
      selectedTabText: '',
      shouldColorTabIndicator,
      progressBar: '',
      progressBarFill: '',
      tabHover: '',
      tabPanel: '',
    },
  });

function Frame({
  theme = themeWith(true),
  children,
  ...props
}: Partial<PlayerFrameProps> & { theme?: Theme; children?: ReactNode }) {
  return (
    <ThemeProvider theme={theme}>
      <PlayerFrame
        lessonTitle="Network foundations"
        slides={[
          { title: 'Welcome', result: 'passed' },
          { title: 'Questions', result: 'failed' },
          { title: 'Practice' },
        ]}
        progress={33.4}
        activeIndex={2}
        onSelect={() => undefined}
        {...props}
      >
        {children}
      </PlayerFrame>
    </ThemeProvider>
  );
}

const Lab = ({ children }: { children: ReactNode }) => <div>{children}</div>;
let changeLab: (state: 'none' | 'ready') => void;

/** A lab that arrives stands around the slide, so React mounts the slide again. */
function Lesson() {
  const [lab, setLab] = useState('none');
  changeLab = setLab;
  const slide = (
    <>
      <p>The slide</p>
      <InFrame place="tools">
        <button>Autograders</button>
      </InFrame>
      <InFrame place="slideControls">
        <button>Next</button>
      </InFrame>
    </>
  );
  return lab === 'none' ? slide : <Lab>{slide}</Lab>;
}

const isBefore = (first: Element, second: Element) =>
  Boolean(
    first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING,
  );

afterEach(cleanup);

describe('the places of the frame', () => {
  it('leaves everything where it is without a frame', () => {
    render(<Lesson />);

    expect(screen.getByText('Next').parentElement).toBe(
      screen.getByText('The slide').parentElement,
    );
  });

  it('puts the tools in the header and the slide controls in the bar', () => {
    render(
      <Frame>
        <Lesson />
      </Frame>,
    );

    expect(
      screen.getByRole('banner').contains(screen.getByText('Autograders')),
    ).toBe(true);
    const bar = screen.getByRole('status').parentElement?.parentElement;
    expect(bar?.contains(screen.getByText('Next'))).toBe(true);
  });

  it('keeps the frame, the focus and the loading text when a lab arrives', () => {
    const { container } = render(
      <Frame>
        <Lesson />
      </Frame>,
    );
    const slide = screen.getByText('The slide');
    const loading = container.querySelector('#error-portal');
    const kept = [
      screen.getByRole('banner'),
      screen.getByRole('navigation'),
      screen.getByRole('status'),
      container.querySelector('#toc-portal-target'),
      loading,
    ];
    loading?.append('Loading the lab');
    const row = screen.getByRole('button', { name: 'Practice' });
    row.focus();

    act(() => changeLab('ready'));

    expect(screen.getByText('The slide')).not.toBe(slide);
    expect(kept.map((element) => element?.isConnected)).toEqual(
      kept.map(() => true),
    );
    expect(screen.getByText('Loading the lab')).toBe(loading);
    expect(document.activeElement).toBe(row);
    expect(screen.getAllByText('Autograders')).toHaveLength(1);
    expect(screen.getAllByText('Next')).toHaveLength(1);
  });

  it('has the slide, its controls and then the lab in the order of the page', () => {
    function InDock({ place }: { place: HTMLElement | null }) {
      return place && createPortal(<button>In the lab</button>, place);
    }
    function WithLab() {
      const [place, setPlace] = useState<HTMLElement | null>(null);
      return (
        <Frame
          dock={{
            label: 'Lab',
            isOpen: true,
            onOpenChange: () => undefined,
            slotRef: setPlace,
          }}
        >
          <Lesson />
          <InDock place={place} />
        </Frame>
      );
    }
    render(<WithLab />);

    const next = screen.getByText('Next');
    expect(isBefore(screen.getByText('The slide'), next)).toBe(true);
    expect(isBefore(next, screen.getByText('In the lab'))).toBe(true);
  });
});

describe('a console over the lesson', () => {
  it('frees the lesson before it gives the focus back', () => {
    let wasInert: boolean | undefined;
    const isInert = () =>
      screen.getByText('The slide').closest('[inert]') !== null;
    // The lab windows free the lesson and give the focus back in the same step.
    function Console({ isOpen }: { isOpen: boolean }) {
      const setCovered = useContext(FramePlacesContext)?.setCovered;
      useLayoutEffect(() => setCovered?.(isOpen), [isOpen, setCovered]);
      useLayoutEffect(() => {
        wasInert = isInert();
      }, [isOpen]);
      return null;
    }
    const tree = (isOpen: boolean) => (
      <Frame>
        <Lesson />
        <Console isOpen={isOpen} />
      </Frame>
    );
    const { rerender } = render(tree(true));
    expect(isInert()).toBe(true);

    rerender(tree(false));
    expect(wasInert).toBe(false);
  });
});

describe('the slide list', () => {
  const markOf = (name: string) => {
    const mark = screen
      .getByRole('button', { name })
      .querySelector('[aria-hidden]');
    if (!mark) throw new Error('The row has no mark.');
    const { backgroundColor, color } = getComputedStyle(mark);
    return { backgroundColor, color };
  };

  it('colours the marks as the theme asks', () => {
    render(<Frame />);
    expect(markOf('Welcome, passed')).toEqual({
      backgroundColor: 'rgb(0, 100, 0)',
      color: paper,
    });
    expect(markOf('Questions, failed').backgroundColor).toBe('rgb(200, 0, 0)');
    cleanup();

    render(<Frame theme={themeWith(false)} />);
    const withoutColour = { backgroundColor: plain, color: white };
    expect(markOf('Welcome, passed')).toEqual(withoutColour);
    expect(markOf('Questions, failed')).toEqual(withoutColour);
  });

  it('is found by the names that the course tests use', () => {
    render(<Frame />);

    const bar = screen.getByTestId('player-progress-bar');
    expect(bar.getAttribute('data-progress')).toBe('33');
    expect(screen.getByTestId('player-progress-label').textContent).toBe('33%');
    expect(screen.getByTestId('player-slide-nav').children).toHaveLength(3);
    expect(screen.getByTestId('player-slide-tab-1').textContent).toBe(
      'Questions',
    );
    expect(screen.getByTestId('player-exit-tab').textContent).toBe(
      'Exit course',
    );
  });

  it('shows the logo of the course in the dialog of a narrow window', () => {
    const { matchMedia } = window;
    const setMatchMedia = (value: unknown) =>
      Object.defineProperty(window, 'matchMedia', {
        configurable: true,
        writable: true,
        value,
      });
    setMatchMedia((media: string) => ({
      matches: media.includes('max-width'),
      media,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
    }));
    try {
      render(<Frame logo={<img alt="Course" src="logo.png" />} />);
      fireEvent.click(
        screen.getByRole('button', { name: 'Course navigation' }),
      );
      expect(
        screen.getByRole('dialog').querySelector('img[alt="Course"]'),
      ).not.toBeNull();
    } finally {
      setMatchMedia(matchMedia);
    }
  });
});
