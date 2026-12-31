import { ReactNode, useContext, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Theme, ThemeProvider } from '@mui/material/styles';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { Provider, useSelector } from 'react-redux';
import { themeColor } from '@rapid-cmi5/ui';

import { notSavedYetNoticeMs, savedAgainNoticeMs } from '../../delivery/policy';
import {
  startVisit,
  type UnitVisit,
} from '../../delivery/testSupport/unitVisit';
import {
  courseAUProgressSel,
  setAuJson,
  setCourseAUProgress,
} from '../../redux/auReducer';
import { activeTabSel } from '../../redux/navigationReducer';
import { store } from '../../redux/store';
import { cmi5Instance } from '../../session/cmi5';
import { useSlideFocus } from '../frame/useSlideFocus';
import { LabDockContext } from '../scenario/lab/LabDock';
import MenuLayout from './MenuLayout';
import UnitResultDialog from '../UnitResultDialog';
import { setUnitResult } from '../../redux/progressNotificationReducer';

// The package entry loads every editor plugin, which Jest cannot parse. The theme,
// the store and the button behind it are the real ones.
jest.mock('@rapid-cmi5/ui', () => {
  const lib = '../../../../../../packages/ui/src/lib';
  return {
    ...jest.requireActual('../testSupport/controls').controls,
    ...jest.requireActual(`${lib}/redux/commonAppReducer`),
    lightTheme: jest.requireActual(`${lib}/styles/muiTheme`).lightTheme,
    darkTheme: jest.requireActual(`${lib}/styles/muiThemeDark`).darkTheme,
    ButtonMainUi: jest.requireActual(`${lib}/utility/buttons`).ButtonMainUi,
    ApiProviders: ({ children }: { children: ReactNode }) => children,
    config: {},
    ctfReducer: (state = {}) => state,
    maxSlideWidth$: { value: 0 },
    useCoursePresentation: () => ({ logoPath: 'logo.svg' }),
  };
});
// The session, the slide, the lab and what they load have specs of their own.
jest.mock('../../hooks/useCMI5Session', () => ({
  useCMI5Session: () => undefined,
}));
jest.mock('../team-consoles/TeamScenarioContext', () => ({}));
jest.mock('../scenario/IndividualGraders', () => ({
  IndividualGraderProvider: ({ children }: { children: ReactNode }) => children,
}));
jest.mock('./AutograderButton', () => ({
  __esModule: true,
  default: () => <button>Autograders</button>,
}));
jest.mock('./StudentInfoButton', () => ({
  __esModule: true,
  default: () => <button>Student Information</button>,
}));
jest.mock('./BuildInfoButton', () => ({
  __esModule: true,
  default: () => <button>Course Info</button>,
}));
jest.mock('../player/RC5Player', () => ({
  __esModule: true,
  default: () => <mockParts.Slide />,
}));
jest.mock('../scenario/ScenarioWrapper', () => ({
  __esModule: true,
  default: ({ children }: { children: ReactNode }) => (
    <mockParts.Lab>{children}</mockParts.Lab>
  ),
}));
jest.mock('../scenario/lab/LabWindows', () => ({
  LabWindows: () => <mockParts.Console />,
}));

let bringLab: () => void;

const mockParts = {
  Slide() {
    const main = useRef<HTMLElement>(null);
    useSlideFocus(useSelector(activeTabSel), main);
    return (
      <main ref={main} tabIndex={-1}>
        The slide
      </main>
    );
  },
  /** A lab that arrives stands around the lesson, so React mounts that again. */
  Lab({ children }: { children: ReactNode }) {
    const [hasLab, setHasLab] = useState(false);
    bringLab = () => setHasLab(true);
    return hasLab ? <div>{children}</div> : children;
  },
  Console() {
    const { slot, setWanted, setHidden } = useContext(LabDockContext);
    return (
      <>
        <button
          onClick={() => {
            setHidden([]);
            setWanted(true);
          }}
        >
          Open a console
        </button>
        <button onClick={() => setWanted(false)}>Close the console</button>
        {slot && createPortal('The console', slot)}
      </>
    );
  },
};

// The course themes are not part of the public entry, so they come from their file.
const { courseLightTheme } = jest.requireActual<{ courseLightTheme: Theme }>(
  '../../../../../../packages/ui/src/lib/styles/theme/courseThemes',
);

const savedAgain =
  'Saved again: your completion and scores are saved. You may have to enter your answers again.';
const waiting =
  'Progress not confirmed yet. Waiting for your course to answer.';
const notSaved =
  'Progress not confirmed. You may have to repeat your last steps.';
const notLoaded =
  'Progress not confirmed. Your earlier progress is not loaded, so you may have to repeat new work.';
const sessionEnded =
  'Progress not confirmed. Your session has ended, so you may have to repeat your last steps.';
const longTimeMs = 600_000;
const focusDelayMs = 150;

// The visit loads a unit with the same slides.
const auJson = {
  auName: 'Lakes',
  dirPath: 'test-unit',
  slides: Array.from({ length: 8 }, (_, index) => ({
    slideTitle: `Slide ${index + 1}`,
    filepath: `slide-${index + 1}.md`,
  })),
};

let visit: UnitVisit;
/** Each text of the live region, once for each change. */
let announced: string[];
let observer: MutationObserver;
let isCompact: boolean;

const region = () => screen.getByRole('status');
const button = (name: string | RegExp) => screen.getByRole('button', { name });
const main = () => screen.getByRole('main');
const click = (name: string | RegExp) =>
  visit.step(() => fireEvent.click(button(name)));

function openPlayer(options?: Parameters<typeof startVisit>[0]) {
  visit = startVisit(options);
  Object.assign(cmi5Instance, { getAuthToken: () => 'made-up' });
  render(
    <Provider store={store}>
      <ThemeProvider theme={courseLightTheme}>
        <MenuLayout />
      </ThemeProvider>
    </Provider>,
  );
  announced = [];
  observer = new MutationObserver(() => {
    announced.push(region().textContent ?? '');
  });
  observer.observe(region(), {
    characterData: true,
    childList: true,
    subtree: true,
  });
}

async function openUnit() {
  await visit.openUnit();
  await visit.step(() => store.dispatch(setAuJson(auJson)));
}

const { matchMedia, ResizeObserver } = window;

beforeEach(() => {
  isCompact = false;
  // jsdom has no layout, so a spec says which width the window has.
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
  window.ResizeObserver = class {
    observe = () => undefined;
    unobserve = () => undefined;
    disconnect = () => undefined;
  };
});

afterEach(async () => {
  observer.disconnect();
  await visit.end();
  cleanup();
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: matchMedia,
  });
  window.ResizeObserver = ResizeObserver;
});

describe('the player in its frame', () => {
  beforeEach(async () => {
    openPlayer();
    await openUnit();
  });

  it('shows the lesson, its slides and what stands in the header', () => {
    const header = screen.getByRole('banner');
    expect(within(header).getByText('Lakes')).toBeTruthy();
    expect(
      within(header)
        .getByRole('img', { name: 'Course or Logo' })
        .getAttribute('src'),
    ).toBe('logo.svg');
    const tools = within(header).getByRole('group', { name: 'Lesson options' });
    for (const name of ['Autograders', 'Student Information', 'Course Info']) {
      expect(within(tools).getByRole('button', { name })).toBeTruthy();
    }
    expect(
      within(screen.getByTestId('player-slide-nav')).getAllByRole('button'),
    ).toHaveLength(8);
    expect(screen.getByText('1 of 8')).toBeTruthy();
    expect(screen.getByText('Reading')).toBeTruthy();
  });

  it('opens the slide of the list that was chosen and gives it the focus', async () => {
    button('Slide 3').focus();
    await click('Slide 3');
    expect(activeTabSel(store.getState())).toBe(2);
    expect(button('Slide 3').getAttribute('aria-current')).toBe('page');
    await visit.wait(focusDelayMs);
    expect(document.activeElement).toBe(main());
  });

  it('keeps the learner on the slide when Escape closes the result', async () => {
    const slide = activeTabSel(store.getState());
    await visit.step(() =>
      store.dispatch(
        setUnitResult({
          outcome: 'passed',
          auTitle: 'Lakes',
          scoredActivityCount: 1,
          gradePercent: 90,
          activities: [
            {
              id: 'lake',
              slideLabel: 'Slide 1',
              title: 'Slide 1',
              scoreLabel: '90%',
            },
            {
              id: 'river',
              slideLabel: 'Slide 2',
              title: 'Rivers',
              scoreLabel: '90%',
            },
          ],
        }),
      ),
    );
    render(
      <Provider store={store}>
        <ThemeProvider theme={courseLightTheme}>
          <UnitResultDialog />
        </ThemeProvider>
      </Provider>,
    );
    const result = screen.getByRole('dialog');
    expect(within(result).getByText('Lesson passed')).toBeTruthy();
    expect(within(result).getAllByText('Slide 1')).toHaveLength(1);
    expect(within(result).getByText('Rivers')).toBeTruthy();
    await visit.step(() => fireEvent.keyDown(result, { key: 'Escape' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(activeTabSel(store.getState())).toBe(slide);
  });

  it('shows the result and the progress of a finished slide', async () => {
    await visit.finishSlide(1);
    expect(button('Slide 2, passed')).toBeTruthy();
    expect(
      screen
        .getByRole('progressbar', { name: 'Lesson progress' })
        .getAttribute('aria-valuenow'),
    ).toBe('13');
  });

  it('distinguishes viewed, completed and unseen slides in the list and on exit', async () => {
    const unit = courseAUProgressSel(store.getState());
    if (!unit) throw new Error('The unit is not loaded.');
    const { slideStatus } = unit.progress;
    await visit.step(() =>
      store.dispatch(
        setCourseAUProgress({
          ...unit,
          progress: {
            ...unit.progress,
            slideStatus: {
              ...slideStatus,
              'slide-2.md': { ...slideStatus['slide-2.md'], viewed: true },
              'slide-3.md': {
                ...slideStatus['slide-3.md'],
                viewed: true,
                completed: true,
              },
            },
          },
        }),
      ),
    );
    expect(button('Slide 2, Reading left')).toBeTruthy();
    expect(button('Slide 3, completed')).toBeTruthy();
    expect(button('Slide 4')).toBeTruthy();
    await click('Lesson summary');
    const summary = within(main()).getByRole('list', {
      name: 'Slide progress',
    });
    expect(summary.getAttribute('role')).toBe('list');
    expect(within(summary).getAllByText('Reading left')).toHaveLength(2);
    expect(within(summary).getByText('Complete')).toBeTruthy();
    expect(within(summary).getAllByText('Not viewed').length).toBeGreaterThan(
      0,
    );
  });

  it('keeps a slide that was failed marked as failed', async () => {
    await visit.finishSlide(1);
    const unit = courseAUProgressSel(store.getState());
    if (!unit) throw new Error('The unit is not loaded.');
    const { slideStatus } = unit.progress;
    const guid = 'slide-2.md';
    await visit.step(() =>
      store.dispatch(
        setCourseAUProgress({
          ...unit,
          progress: {
            ...unit.progress,
            slideStatus: {
              ...slideStatus,
              [guid]: { ...slideStatus[guid], failed: true },
            },
          },
        }),
      ),
    );
    expect(button('Slide 2, failed')).toBeTruthy();
  });

  it('shows the exit page as the main landmark with the focus', async () => {
    button('Lesson summary').focus();
    await click('Lesson summary');
    await visit.wait(focusDelayMs);
    expect(main().id).toBe('main-content');
    expect(main().contains(screen.getByTestId('player-exit-slide'))).toBe(true);
    expect(document.activeElement).toBe(main());
    expect(screen.queryByText('The slide')).toBeNull();
  });

  it('changes between the light and the dark theme', async () => {
    const isDark = () => themeColor(store.getState()) === 'dark';
    const before = isDark();
    await visit.step(() =>
      fireEvent.click(button(isDark() ? 'Light theme' : 'Dark theme')),
    );
    expect(isDark()).toBe(!before);
    await visit.step(() =>
      fireEvent.click(button(isDark() ? 'Light theme' : 'Dark theme')),
    );
    expect(isDark()).toBe(before);
  });

  it('keeps the frame when a lab arrives and mounts the lesson again', async () => {
    const parts = () => [
      screen.getByRole('banner'),
      button('Slide 1, Reading left'),
      region(),
      screen.getByTestId('player-slide-content'),
    ];
    const before = parts();
    const slide = main();
    await visit.step(bringLab);
    expect(main()).not.toBe(slide);
    parts().forEach((part, index) => expect(part).toBe(before[index]));
    expect(screen.getAllByRole('button', { name: 'Autograders' })).toHaveLength(
      1,
    );
  });

  it('has a place for the lab only while a console wants it', async () => {
    const dock = () => screen.queryByRole('region', { name: 'Lab' });
    const split = () => screen.queryByRole('button', { name: 'Split screen' });
    expect([dock(), split()]).toEqual([null, null]);

    await click('Open a console');
    expect(dock()?.textContent).toBe('The console');
    await click('Split screen');
    expect(dock()).toBeNull();
    expect(split()?.getAttribute('aria-pressed')).toBe('false');

    // Asking for the console again shows the place that was hidden.
    await click('Open a console');
    expect(dock()?.textContent).toBe('The console');

    await click('Close the console');
    expect([dock(), split()]).toEqual([null, null]);
  });
});

describe('the player in a narrow window', () => {
  it('gives the focus to what was chosen in the dialog', async () => {
    isCompact = true;
    openPlayer();
    await openUnit();
    for (const name of ['Slide 2', 'Lesson summary']) {
      await click('Course navigation');
      await click(name);
      await visit.wait(1000);
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(document.activeElement).toBe(main());
    }
    expect(screen.getByTestId('player-exit-slide')).toBeTruthy();
  });
});

describe('the save status in the frame', () => {
  beforeEach(async () => {
    openPlayer();
    await openUnit();
  });

  it('stays empty while every save is accepted', async () => {
    await visit.finishSlide(1);
    const save = visit.lms.hold('save');
    await visit.finishSlide(2);
    await visit.wait(notSavedYetNoticeMs - 1);
    await visit.step(save.accept);

    expect(region().textContent).toBe('');
    // The icon would stand without a text.
    expect(region().parentElement?.querySelector('svg')).toBeNull();
    expect(announced).toEqual([]);
    expect(visit.storedSlides()).toEqual([1, 2]);
  });

  it('announces a failure once, and once that saving works again', async () => {
    visit.lms.answerAll('save', 503);
    await visit.finishSlide(1);
    await visit.finishSlide(2);
    await visit.wait(longTimeMs);
    expect(announced).toEqual([notSaved]);

    visit.lms.acceptAgain('save');
    await visit.finishSlide(3);
    expect(region().textContent).toBe(savedAgain);
    expect(visit.isRecordStored()).toBe(true);
    await visit.wait(savedAgainNoticeMs);
    expect(announced).toEqual([notSaved, savedAgain, '']);
  });

  it('does not take a page for the answer to a save', async () => {
    visit.lms.answerAll('save', 200, '<!doctype html><title>Sign in</title>');
    await visit.finishSlide(1);
    await visit.finishSlide(2);
    await visit.wait(longTimeMs);

    expect(announced).toEqual([notSaved]);
    expect(visit.isRecordStored()).toBe(false);
  });

  it('tells when a save has no answer', async () => {
    const save = visit.lms.hold('save');
    await visit.finishSlide(1);
    await visit.wait(notSavedYetNoticeMs - 1);
    expect(announced).toEqual([]);
    await visit.wait(longTimeMs);
    expect(announced).toEqual([waiting]);

    await visit.step(save.disconnect);
    expect(announced).toEqual([waiting, notSaved]);
  });

  it('says nothing about two saves that overlap and are accepted', async () => {
    const older = visit.lms.hold('save');
    const newer = visit.lms.hold('save');
    await visit.finishSlide(1);
    await visit.finishSlide(2);
    await visit.step(older.accept);
    await visit.step(newer.accept);
    await visit.wait(longTimeMs);

    expect(announced).toEqual([]);
  });

  it('announces once that the session has ended', async () => {
    visit.lms.answerAll('save', 401);
    await visit.finishSlide(1);
    await visit.finishSlide(2);
    await visit.wait(longTimeMs);

    expect(announced).toEqual([sessionEnded]);
  });

  it('keeps one region, so nothing on the exit page is announced too', async () => {
    const before = region();
    visit.lms.answerAll('save', 400);
    await visit.finishSlide(1);
    await visit.openExitTab();

    expect(region()).toBe(before);
    expect(region().textContent).toBe(notSaved);
    expect(getComputedStyle(region()).position).toBe('absolute');
    expect(screen.getByTestId('player-exit-slide').textContent).toContain(
      'Your latest lesson progress could not be confirmed.',
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(0);
  });

  it('offers no button of its own', async () => {
    const countButtons = () => screen.getAllByRole('button').length;
    const before = countButtons();
    visit.lms.answerAll('save', 503);
    await visit.finishSlide(1);

    expect(region().textContent).toBe(notSaved);
    expect(countButtons()).toBe(before);
  });
});

it('tells that earlier progress is not loaded, until it is', async () => {
  openPlayer();
  visit.seedEarlierVisit(4);
  visit.lms.answerAll('read', 503);
  await openUnit();
  await visit.finishSlide(1);
  await visit.wait(longTimeMs);
  expect(announced).toEqual([notLoaded]);
  expect(visit.lms.countSaves()).toBe(0);

  visit.lms.acceptAgain('read');
  await visit.finishSlide(2);
  await visit.finishSlide(3);
  await visit.wait(savedAgainNoticeMs);
  expect(region().textContent).toBe('');
  expect(announced).toContain(savedAgain);
  expect(visit.storedSlides()).toEqual([1, 2, 3, 4]);
});

it('tells below the header that a test saves nothing, and announces nothing', async () => {
  openPlayer({ isTest: true });
  await openUnit();
  expect(screen.getByRole('note').textContent).toBe(
    'This is a test. Nothing is saved, and a reload starts from the beginning.',
  );
  await visit.finishSlide(1);
  await visit.wait(longTimeMs);

  expect(screen.getAllByRole('note')).toHaveLength(1);
  expect(region().textContent).toBe('');
  expect(announced).toEqual([]);
  expect(document.querySelectorAll('[aria-live]')).toHaveLength(0);
  expect(visit.lms.log).toEqual([]);
});

it('shows no line about a test in a visit that is saved', async () => {
  openPlayer();
  await openUnit();
  expect(screen.queryByRole('note')).toBeNull();
  visit.lms.answerAll('save', 503);
  await visit.finishSlide(1);
  await visit.wait(longTimeMs);
  expect(region().textContent).not.toBe('');
  expect(screen.queryByRole('note')).toBeNull();
});
