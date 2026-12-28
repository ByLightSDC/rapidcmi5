import { ReactNode, useContext, useLayoutEffect, useState } from 'react';
import { createTheme, ThemeProvider } from '@mui/material/styles';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { FramePlacesContext, InFrame } from './FramePlaces';
import PlayerFrame, { PlayerFrameProps } from './PlayerFrame';
import type { SlideEntry } from './ContentsList';

const theme = createTheme({
  nav: {
    fill: '',
    icon: '',
    currentTabIndicator: '',
    deselectedTab: '',
    deselectedTabText: '',
    deselectedTabBorder: '',
    selectedTab: '',
    selectedTabBorder: '',
    selectedTabText: '',
    shouldColorTabIndicator: true,
    progressBar: '',
    progressBarFill: '',
    tabHover: '',
    tabPanel: '',
  },
});

const slides: SlideEntry[] = [
  { title: 'Welcome', result: 'passed' },
  { title: 'Questions', result: 'failed' },
  { title: 'Practice' },
  { title: 'Summary', lockedReason: 'Pass the questions first.' },
];

let selected: number[];

/** A lab window tells the frame from inside the lesson that it covers the window. */
function Cover({ isCovered }: { isCovered: boolean }) {
  const setCovered = useContext(FramePlacesContext)?.setCovered;
  useLayoutEffect(() => setCovered?.(isCovered), [isCovered, setCovered]);
  return null;
}

function Subject({
  isCovered = false,
  slideControls,
  ...props
}: Partial<PlayerFrameProps> & {
  isCovered?: boolean;
  slideControls?: ReactNode;
}) {
  const [activeIndex, setActiveIndex] = useState(props.activeIndex ?? 2);
  return (
    <ThemeProvider theme={theme}>
      <PlayerFrame
        lessonTitle="Network foundations"
        slides={slides}
        progress={33.4}
        {...props}
        activeIndex={activeIndex}
        onSelect={(index) => {
          selected.push(index);
          setActiveIndex(index);
        }}
      >
        <p>The slide</p>
        <InFrame place="slideControls">{slideControls}</InFrame>
        <Cover isCovered={isCovered} />
      </PlayerFrame>
    </ThemeProvider>
  );
}

const originalMatchMedia = window.matchMedia;

/** jsdom has no layout, so a spec says which width the window has. */
function setCompactWindow(isCompact: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (media: string) => ({
      matches: isCompact && media.includes('max-width'),
      media,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
    }),
  });
}

const rows = () =>
  within(screen.getByRole('navigation', { name: 'Slides' })).getAllByRole(
    'button',
  );
const row = (name: string | RegExp) => screen.getByRole('button', { name });

beforeEach(() => {
  selected = [];
  setCompactWindow(false);
});

afterEach(() => {
  cleanup();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: originalMatchMedia,
  });
});

describe('the slide list', () => {
  it('names each slide with its result and marks the current one', () => {
    render(<Subject />);

    const names = [
      'Welcome, passed',
      'Questions, failed',
      'Practice',
      'Summary, locked. Pass the questions first.',
      'Exit',
    ];
    expect(names.map(row)).toEqual(rows());
    expect(row('Practice').getAttribute('aria-current')).toBe('page');
    expect(row('Welcome, passed').getAttribute('aria-current')).toBeNull();
  });

  it('opens a slide and the exit page, but not a locked slide', () => {
    render(<Subject />);

    fireEvent.click(row(/^Summary, locked/));
    expect(selected).toEqual([]);

    fireEvent.click(row('Welcome, passed'));
    fireEvent.click(row('Exit'));
    expect(selected).toEqual([0, 4]);
    expect(row('Exit').getAttribute('aria-current')).toBe('page');
  });

  it('tells that a locked slide is not available', () => {
    render(<Subject />);

    expect(row(/^Summary, locked/).getAttribute('aria-disabled')).toBe('true');
    expect(row('Practice').getAttribute('aria-disabled')).toBeNull();
  });

  it('gives the progress as a whole percentage', () => {
    render(<Subject />);

    const bar = screen.getByRole('progressbar', { name: 'Slide progress' });
    expect(bar.getAttribute('aria-valuenow')).toBe('33');
    expect(screen.getByText('33%')).toBeTruthy();
  });
});

describe('the frame in a wide window', () => {
  it('hides and shows the list with one button', () => {
    render(<Subject />);

    const toggle = row('Hide navigation');
    fireEvent.click(toggle);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(row('Course navigation')).toBe(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('false');

    fireEvent.click(toggle);
    expect(rows()).toHaveLength(5);
  });

  it('keeps the slide in place when the lab opens beside it', () => {
    let slot: HTMLElement | null = null;
    const dock = (isOpen: boolean) => ({
      label: 'Lab',
      isOpen,
      onOpenChange: () => undefined,
      slotRef: (element: HTMLDivElement | null) => {
        slot = element;
      },
    });
    const { rerender } = render(<Subject dock={dock(false)} />);
    const slide = screen.getByText('The slide');
    expect(slot).toBeNull();

    rerender(<Subject dock={dock(true)} />);
    expect(slot).toBe(screen.getByRole('region', { name: 'Lab' }));
    expect(screen.getByText('The slide')).toBe(slide);
    expect(row('Split screen').getAttribute('aria-pressed')).toBe('true');
  });

  it('tells about saving in a region that is there before the text', () => {
    const { rerender } = render(<Subject />);
    const region = screen.getByRole('status');
    expect(region.textContent).toBe('');

    rerender(
      <Subject saveStatus={{ text: 'Not confirmed.', isWarning: true }} />,
    );
    expect(screen.getByRole('status')).toBe(region);
    expect(region.textContent).toBe('Not confirmed.');
  });

  it('gives the position and the result of the slide', () => {
    render(<Subject activeIndex={1} visitNotice="This is a test." />);

    expect(screen.getByText('2 of 4 · Not passed')).toBeTruthy();
    expect(screen.getByRole('note').textContent).toBe('This is a test.');
  });
});

describe('the frame under a console', () => {
  const dock = {
    label: 'Lab',
    isOpen: true,
    onOpenChange: () => undefined,
    slotRef: () => undefined,
  };
  const isInert = (element: HTMLElement) => element.closest('[inert]') !== null;

  it('takes what the console hides out of use, and gives it back', () => {
    const { rerender } = render(
      <Subject dock={dock} slideControls={<button>Next</button>} isCovered />,
    );
    const hidden = [
      screen.getByText('Skip to main content'),
      screen.getByLabelText('Hide navigation'),
      screen.getByLabelText('Slides'),
      screen.getByText('The slide'),
      screen.getByLabelText('Resize Lab'),
      screen.getByText('Next'),
    ];
    expect(hidden.map(isInert)).toEqual(hidden.map(() => true));

    rerender(<Subject dock={dock} slideControls={<button>Next</button>} />);
    expect(hidden.map(isInert)).toEqual(hidden.map(() => false));
  });

  it('leaves the place of the lab and the save status in use', () => {
    render(<Subject dock={dock} isCovered />);

    expect(isInert(screen.getByLabelText('Lab'))).toBe(false);
    expect(isInert(screen.getByRole('status'))).toBe(false);
  });

  it('closes the open list of a narrow window for good', async () => {
    setCompactWindow(true);
    const { rerender } = render(<Subject />);
    fireEvent.click(row('Course navigation'));
    expect(screen.getByRole('dialog')).toBeTruthy();

    rerender(<Subject isCovered />);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    rerender(<Subject />);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('the frame in a narrow window', () => {
  beforeEach(() => setCompactWindow(true));

  it('opens the list in a dialog that closes with the choice of a slide', async () => {
    render(<Subject infoTools={<button>About</button>} />);
    expect(screen.queryByRole('navigation')).toBeNull();
    expect(screen.queryByRole('button', { name: 'About' })).toBeNull();

    fireEvent.click(row('Course navigation'));
    const dialog = screen.getByRole('dialog', { name: 'Course navigation' });
    expect(within(dialog).getByRole('button', { name: 'About' })).toBeTruthy();

    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Welcome, passed' }),
    );
    expect(selected).toEqual([0]);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('has no place for the lab', () => {
    render(
      <Subject
        dock={{
          label: 'Lab',
          isOpen: true,
          onOpenChange: () => undefined,
          slotRef: () => undefined,
        }}
      />,
    );

    expect(screen.queryByRole('region', { name: 'Lab' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Split screen' })).toBeNull();
  });
});
