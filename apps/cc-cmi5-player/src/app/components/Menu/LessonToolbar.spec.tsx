import { ThemeProvider } from '@mui/material/styles';
import { cleanup, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';

import { notSavedYetNoticeMs, savedAgainNoticeMs } from '../../delivery/policy';
import {
  startVisit,
  type UnitVisit,
} from '../../delivery/testSupport/unitVisit';
import { store } from '../../redux/store';
import { playerLightTheme } from '../../styles/playerTheme';
import ExitSlide from '../ExitSlide';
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

const savedAgain = 'Your finished work is saved.';
const waiting =
  'Your latest progress is not confirmed yet. Waiting for your course to answer.';
const notSaved =
  'Your latest progress could not be confirmed. You may have to repeat your last steps.';
const notLoaded =
  'Your earlier progress is not loaded, so new work is not confirmed. You may have to repeat it.';
const sessionEnded =
  'Your session has ended, so new work is not confirmed. You may have to repeat your last steps.';
const longTimeMs = 600_000;

let visit: UnitVisit;
/** Each text that a screen reader reads out, once for each change of the region. */
let announced: string[];
let observer: MutationObserver;

const region = () => screen.getByRole('status');
const noop = () => undefined;

function openToolbar(options?: Parameters<typeof startVisit>[0]) {
  visit = startVisit(options);
  render(
    <Provider store={store}>
      <ThemeProvider theme={playerLightTheme}>
        <LessonToolbar
          isMenuDrawerOpen={false}
          isSplitPanelShown={false}
          onDrawerOpen={noop}
          onDrawerClose={noop}
          onSplitOn={noop}
          onSplitOff={noop}
        />
        <ExitSlide />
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

const { ResizeObserver: realResizeObserver } = globalThis;
const realHeight = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  'offsetHeight',
) as PropertyDescriptor;
let toolbarHeight: number;
let measureToolbar: (() => void) | undefined;

// The test page has no layout, so a test gives the toolbar its height.
beforeEach(() => {
  toolbarHeight = 39;
  globalThis.ResizeObserver = class {
    constructor(private readonly callback: ResizeObserverCallback) {}
    observe = (element: Element) => {
      if (element === screen.getByRole('toolbar')) {
        measureToolbar = () => this.callback([], this);
      }
    };
    unobserve = noop;
    disconnect = () => {
      measureToolbar = undefined;
    };
  };
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get(this: HTMLElement) {
      return this.getAttribute('role') === 'toolbar' ? toolbarHeight : 0;
    },
  });
});

afterEach(async () => {
  observer.disconnect();
  await visit.end();
  cleanup();
  globalThis.ResizeObserver = realResizeObserver;
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', realHeight);
});

describe('the save status in the toolbar', () => {
  beforeEach(async () => {
    openToolbar();
    await visit.openUnit();
  });

  it('stays empty while every save is accepted', async () => {
    await visit.finishSlide(1);
    const save = visit.lms.hold('save');
    await visit.finishSlide(2);
    await visit.wait(notSavedYetNoticeMs - 1);
    await visit.step(save.accept);

    expect(region().textContent).toBe('');
    expect(announced).toEqual([]);
    expect(visit.storedSlides()).toEqual([1, 2]);
  });

  it('announces a failure once, and once that saving works again', async () => {
    visit.lms.refuse('save', 503);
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
    visit.lms.refuse('save', 401);
    await visit.finishSlide(1);
    await visit.finishSlide(2);
    await visit.wait(longTimeMs);

    expect(announced).toEqual([sessionEnded]);
  });

  it('keeps one region, so nothing on the exit page is announced too', async () => {
    const before = region();
    visit.lms.refuse('save', 400);
    await visit.finishSlide(1);

    expect(region()).toBe(before);
    expect(region().textContent).toBe(notSaved);
    expect(screen.getByTestId('player-exit-slide').textContent).toContain(
      'Your latest lesson progress could not be confirmed.',
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(0);
  });

  it('offers no button of its own', async () => {
    const countButtons = () => screen.getAllByRole('button').length;
    const before = countButtons();
    visit.lms.refuse('save', 503);
    await visit.finishSlide(1);

    expect(region().textContent).toBe(notSaved);
    expect(countButtons()).toBe(before);
  });
});

it('tells that earlier progress is not loaded, until it is', async () => {
  openToolbar();
  visit.seedEarlierVisit(4);
  visit.lms.refuse('read', 503);
  await visit.openUnit();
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

describe('the space for a toolbar of more than one row', () => {
  const space = () =>
    document.documentElement.style.getPropertyValue('--toolbar-extra-height');

  it.each([
    ['nothing for the one row that the slide leaves free', 39, '0px'],
    ['a second row', 70, '30px'],
    ['a notice of several lines', 146, '106px'],
  ])('is %s', async (_name, height, expected) => {
    openToolbar();
    toolbarHeight = height;
    await visit.step(() => measureToolbar?.());

    expect(space()).toBe(expected);
  });

  it('goes away with the toolbar', async () => {
    openToolbar();
    toolbarHeight = 70;
    await visit.step(() => measureToolbar?.());
    cleanup();

    expect(space()).toBe('');
    expect(measureToolbar).toBeUndefined();
  });
});

it('stays empty in test mode', async () => {
  openToolbar({ isTest: true });
  await visit.openUnit();
  await visit.finishSlide(1);
  await visit.wait(longTimeMs);

  expect(region().textContent).toBe('');
  expect(announced).toEqual([]);
  expect(visit.lms.log).toEqual([]);
});
