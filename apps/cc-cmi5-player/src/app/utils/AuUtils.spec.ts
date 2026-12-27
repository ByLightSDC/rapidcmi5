import type { CourseAU } from '@rapid-cmi5/cmi5-build-common';
import { logger } from '../debug';
import { courseAUProgressSel, setCourseAUProgress } from '../redux/auReducer';
import { setActiveTab } from '../redux/navigationReducer';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import type { CourseAUProgress } from '../types/CourseAUProgress';
import { getSlideState } from './Cmi5Helpers';
import {
  getCourseAUProgressFromLRS,
  getFirstIncompleteSlideIndex,
  initializeCourseAUProgress,
} from './CourseAUProgressHelpers';
import { checkForDevMode } from './DevMode';
import {
  handleSlideEngaged,
  handleSlideViewed,
  reportResumedCompletion,
} from './LmsStatementManager';
import { progressAU, recordSlideEngagement, resumeAU } from './AuUtils';

jest.mock('../redux/auReducer', () => ({
  courseAUProgressSel: jest.fn(),
  setCourseAUProgress: jest.fn((payload) => ({
    type: 'setCourseAUProgress',
    payload,
  })),
}));

jest.mock('../redux/navigationReducer', () => ({
  setActiveTab: jest.fn((payload) => ({ type: 'setActiveTab', payload })),
}));

jest.mock('../redux/store', () => ({
  store: { getState: jest.fn(), subscribe: () => () => undefined },
}));

jest.mock('../session/cmi5', () => ({
  cmi5Instance: {
    xapi: {},
    getLaunchParameters: jest.fn(() => ({
      activityId: 'https://example.com/course',
    })),
  },
}));

jest.mock('./Cmi5Helpers', () => ({
  getSlideState: jest.fn(),
}));

jest.mock('./CourseAUProgressHelpers', () => ({
  ...jest.requireActual('./CourseAUProgressHelpers'),
  getCourseAUProgressFromLRS: jest.fn(),
  getFirstIncompleteSlideIndex: jest.fn(),
  initializeCourseAUProgress: jest.fn(),
}));

jest.mock('./DevMode', () => ({
  checkForDevMode: jest.fn(),
}));

jest.mock('./LmsStatementManager', () => ({
  handleSlideViewed: jest.fn(),
  handleSlideEngaged: jest.fn().mockResolvedValue(undefined),
  recordFinishedSlides: jest.fn(() => false),
  reportResumedCompletion: jest.fn(),
}));

jest.mock('../debug', () => ({
  logger: {
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
  },
}));

const helpers = jest.requireActual<typeof import('./CourseAUProgressHelpers')>(
  './CourseAUProgressHelpers',
);

const mockCourseProgressSelector = courseAUProgressSel as jest.Mock;
const mockGetStoredProgress = getCourseAUProgressFromLRS as jest.Mock;
const mockGetFirstIncompleteSlide = getFirstIncompleteSlideIndex as jest.Mock;
const mockInitializeProgress = initializeCourseAUProgress as jest.Mock;
const mockGetSlideState = getSlideState as jest.Mock;
const mockCheckForDevMode = checkForDevMode as jest.Mock;
const mockHandleSlideViewed = handleSlideViewed as jest.Mock;
const mockStoreGetState = store.getState as jest.Mock;
const mockLogger = logger as jest.Mocked<typeof logger>;

const auJson: CourseAU = {
  auName: 'Test AU',
  dirPath: 'test-au',
  slides: [
    { slideTitle: 'First slide', filepath: 'first.md' },
    { slideTitle: 'Second slide', filepath: 'second.md' },
  ],
};

function makeProgress(
  overrides: Partial<CourseAUProgress> = {},
): CourseAUProgress {
  return {
    courseStructure: {
      auId: 'test-au',
      auTitle: 'Test AU',
      totalSlides: 2,
      slides: [
        { slideIndex: 0, slideGuid: 'first.md', slideTitle: 'First slide' },
        { slideIndex: 1, slideGuid: 'second.md', slideTitle: 'Second slide' },
      ],
    },
    slideActivitiesMeta: {},
    progress: {
      auProgress: 0,
      auCompleted: false,
      auPassed: false,
      totalProgressSteps: 2,
      slideStatus: {},
      activityStatus: {},
    },
    lastUpdated: '2026-01-01T00:00:00.000Z',
    version: '1',
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockCheckForDevMode.mockReturnValue(false);
  mockHandleSlideViewed.mockResolvedValue(undefined);
  mockStoreGetState.mockReturnValue({ au: {}, navigation: { activeTab: 0 } });
  // The helpers remember what is known about the stored progress per load.
  helpers.beginCourseAUProgress({ auJson });
  cmi5Instance.xapi = {} as typeof cmi5Instance.xapi;
  delete process.env['NX_PUBLIC_E2E_FORCE_FRESH_LAUNCH'];
});

describe('resumeAU', () => {
  it('returns without accessing the LRS in development mode', async () => {
    mockCheckForDevMode.mockReturnValue(true);
    const dispatch = jest.fn();
    const initialized = { current: false };

    await resumeAU(dispatch, initialized, auJson);

    expect(mockGetStoredProgress).not.toHaveBeenCalled();
    expect(dispatch).not.toHaveBeenCalled();
    expect(initialized.current).toBe(false);
  });

  it('fails fast when XAPI is unavailable', async () => {
    cmi5Instance.xapi = null;

    await expect(
      resumeAU(jest.fn(), { current: false }, auJson),
    ).rejects.toThrow('XAPI null after authentication');
    expect(mockGetSlideState).not.toHaveBeenCalled();
  });

  it('merges restored progress with the current course structure', async () => {
    const current = helpers.initializeCourseAUProgress({ auJson });
    const restored = helpers.initializeCourseAUProgress({
      auJson: { ...auJson, slides: auJson.slides.slice(0, 1) },
    });
    restored.version = 'restored-version';
    Object.assign(restored.progress.slideStatus['first.md'], {
      viewed: true,
      completed: true,
      passed: true,
    });
    Object.assign(restored.progress, {
      auProgress: 100,
      auCompleted: true,
      auPassed: true,
    });
    const dispatch = jest.fn();
    const initialized = { current: false };
    mockGetStoredProgress.mockResolvedValue(restored);
    mockCourseProgressSelector.mockReturnValue(current);
    mockGetFirstIncompleteSlide.mockImplementationOnce(
      helpers.getFirstIncompleteSlideIndex,
    );

    await resumeAU(dispatch, initialized, auJson);

    expect(mockGetStoredProgress).toHaveBeenCalledWith(
      'https://example.com/course',
    );
    expect(initialized.current).toBe(true);
    const merged: CourseAUProgress = dispatch.mock.calls[0][0].payload;
    expect(merged).toMatchObject({
      courseStructure: current.courseStructure,
      lastUpdated: restored.lastUpdated,
      version: restored.version,
      progress: {
        auProgress: 100,
        auCompleted: false,
        auPassed: false,
        totalProgressSteps: 2,
        slideStatus: {
          'first.md': restored.progress.slideStatus['first.md'],
          'second.md': current.progress.slideStatus['second.md'],
        },
      },
    });
    expect(dispatch).toHaveBeenNthCalledWith(2, setActiveTab(1));
    Object.assign(merged.progress.slideStatus['second.md'], {
      viewed: true,
      dwellCompleted: true,
    });
    helpers.getSlideChangedStatus(merged, 'second.md');
    expect(helpers.calculateProgressPercentage(merged)).toBe(100);
    expect(helpers.isAUCompletedCheck(merged)).toBe(true);
  });

  it.each(['removed', 'replaced'])(
    'reconciles an unfinished slide that was %s before resume',
    async (change) => {
      const replaced = change === 'replaced';
      const restored = helpers.initializeCourseAUProgress({ auJson });
      Object.assign(restored.progress.slideStatus['first.md'], {
        completed: true,
        passed: true,
      });
      restored.progress.auProgress = 50;
      const slides = [auJson.slides[0]];
      if (replaced) slides.push({ filepath: 'new.md', slideTitle: 'New' });
      const course = { ...auJson, slides };
      mockGetStoredProgress.mockResolvedValue(restored);
      const current = helpers.initializeCourseAUProgress({ auJson: course });
      mockCourseProgressSelector.mockReturnValue(current);
      mockGetFirstIncompleteSlide.mockImplementationOnce(
        helpers.getFirstIncompleteSlideIndex,
      );
      const dispatch = jest.fn();

      await resumeAU(dispatch, { current: false }, course);

      const merged = dispatch.mock.calls[0][0].payload;
      expect(reportResumedCompletion).toHaveBeenCalledWith(
        restored,
        merged,
        current,
      );
      const { progress } = merged;
      expect(Object.keys(progress.slideStatus)).toEqual(
        slides.map((s) => s.filepath),
      );
      expect(progress.auProgress).toBe(replaced ? 50 : 100);
      expect(progress.auCompleted).toBe(!replaced);
      expect(progress.auPassed).toBe(!replaced);
      expect(dispatch).toHaveBeenLastCalledWith(setActiveTab(replaced ? 1 : 0));
    },
  );

  it('keeps current metadata when optional restored metadata is empty', async () => {
    const current = makeProgress({ version: 'current-version' });
    const restored = makeProgress({ lastUpdated: '', version: '' });
    const dispatch = jest.fn();
    mockGetStoredProgress.mockResolvedValue(restored);
    mockCourseProgressSelector.mockReturnValue(current);
    mockGetFirstIncompleteSlide.mockReturnValue(0);

    await resumeAU(dispatch, { current: false }, auJson);

    const merged = (dispatch.mock.calls[0][0] as { payload: CourseAUProgress })
      .payload;
    expect(merged.version).toBe('current-version');
    expect(merged.lastUpdated).toEqual(expect.any(String));
    expect(merged.lastUpdated).not.toBe('');
  });

  it('honors the fresh-launch E2E override', async () => {
    process.env['NX_PUBLIC_E2E_FORCE_FRESH_LAUNCH'] = 'true';
    mockGetStoredProgress.mockResolvedValue(makeProgress());
    mockCourseProgressSelector.mockReturnValue(makeProgress());
    mockGetFirstIncompleteSlide.mockReturnValue(1);
    const dispatch = jest.fn();

    await resumeAU(dispatch, { current: false }, auJson);

    expect(dispatch).toHaveBeenLastCalledWith(setActiveTab(0));
  });

  it('keeps the record and the open slide when no LRS progress exists', async () => {
    const dispatch = jest.fn();
    const initialized = { current: false };
    const progress = makeProgress();
    mockGetStoredProgress.mockResolvedValue(null);
    mockCourseProgressSelector.mockReturnValue(progress);
    mockStoreGetState.mockReturnValue({
      au: { courseAUProgress: progress },
      navigation: { activeTab: 1 },
    });

    await resumeAU(dispatch, initialized, auJson);

    expect(dispatch).not.toHaveBeenCalled();
    expect(mockHandleSlideViewed).toHaveBeenCalledWith(
      expect.objectContaining({
        slideGuid: 'second.md',
        slideNumber: 1,
        makeProgress: true,
      }),
      dispatch,
      store.getState,
    );
    expect(initialized.current).toBe(true);
  });

  it('builds a fresh record only when the store has none', async () => {
    const freshProgress = makeProgress();
    const dispatch = jest.fn();
    mockGetStoredProgress.mockResolvedValue(null);
    mockCourseProgressSelector.mockReturnValue(undefined);
    mockInitializeProgress.mockReturnValue(freshProgress);
    mockStoreGetState.mockReturnValue({
      au: { courseAUProgress: freshProgress },
      navigation: { activeTab: 0 },
    });

    await resumeAU(dispatch, { current: false }, auJson);

    expect(mockInitializeProgress).toHaveBeenCalledWith({ auJson });
    expect(dispatch.mock.calls).toEqual([[setCourseAUProgress(freshProgress)]]);
    expect(mockHandleSlideViewed).toHaveBeenCalledWith(
      expect.objectContaining({ slideGuid: 'first.md', slideNumber: 0 }),
      dispatch,
      store.getState,
    );
  });

  it('falls back to the legacy bookmark when restoration fails', async () => {
    const dispatch = jest.fn();
    mockGetStoredProgress.mockRejectedValue({ response: { status: 503 } });
    mockGetSlideState.mockResolvedValue({ currentSlide: 4 });

    await resumeAU(dispatch, { current: false }, auJson);

    expect(dispatch).toHaveBeenCalledWith(setActiveTab(4));
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error during AU resume, falling back to legacy bookmark',
      { status: 503 },
      'auManager',
    );
  });

  it.each([
    ['finds no bookmark', () => Promise.reject(new Error('No bookmark'))],
    ['finds a bookmark', () => Promise.resolve({ currentSlide: 4 })],
  ])(
    'changes nothing when the fallback %s after the caller is gone',
    async (_, answer) => {
      const dispatch = jest.fn();
      let isCurrent = true;
      mockGetStoredProgress.mockRejectedValue({ response: { status: 503 } });
      mockGetSlideState.mockImplementation(() => {
        isCurrent = false;
        return answer();
      });

      await resumeAU(dispatch, { current: false }, auJson, () => isCurrent);

      expect(mockGetSlideState).toHaveBeenCalledTimes(1);
      expect(dispatch).not.toHaveBeenCalled();
    },
  );

  describe.each([
    ['before the unit is loaded again', false],
    ['after the unit is loaded again', true],
  ])('when the caller is gone %s', (_, isLoadedAgain) => {
    it.each([
      ['finds progress', async () => makeProgress()],
      ['finds no progress', async () => null],
      ['fails', () => Promise.reject({ response: { status: 503 } })],
    ])('changes nothing when the read %s', async (_result, answer) => {
      const dispatch = jest.fn();
      const initialized = { current: false };
      let isCurrent = true;
      mockCourseProgressSelector.mockReturnValue(makeProgress());
      mockStoreGetState.mockReturnValue({
        au: { courseAUProgress: makeProgress() },
        navigation: { activeTab: 0 },
      });
      mockGetStoredProgress.mockImplementation(() => {
        isCurrent = false;
        if (isLoadedAgain) helpers.beginCourseAUProgress({ auJson });
        return answer();
      });

      await resumeAU(dispatch, initialized, auJson, () => isCurrent);

      expect(initialized.current).toBe(false);
      expect(dispatch).not.toHaveBeenCalled();
      expect(mockHandleSlideViewed).not.toHaveBeenCalled();
      expect(mockGetSlideState).not.toHaveBeenCalled();
      expect(helpers.isStoredProgressKnown()).toBe(false);
    });
  });

  it('records the open slide and later navigation when restoration fails', async () => {
    const initialized = { current: false };
    const dispatch = jest.fn();
    mockGetStoredProgress.mockRejectedValue({ response: { status: 503 } });
    mockGetSlideState.mockResolvedValue({ currentSlide: 0 });
    mockStoreGetState.mockReturnValue({
      au: { courseAUProgress: makeProgress() },
      navigation: { activeTab: 0 },
    });

    await resumeAU(dispatch, initialized, auJson);

    expect(initialized.current).toBe(true);
    expect(mockHandleSlideViewed).toHaveBeenCalledWith(
      expect.objectContaining({ slideNumber: 0, makeProgress: true }),
      dispatch,
      store.getState,
    );
  });

  it('falls back when the current course structure is unavailable', async () => {
    const dispatch = jest.fn();
    mockGetStoredProgress.mockResolvedValue(makeProgress());
    mockCourseProgressSelector.mockReturnValue(undefined);
    mockGetSlideState.mockResolvedValue({ currentSlide: 1 });

    await resumeAU(dispatch, { current: false }, auJson);

    expect(dispatch).toHaveBeenCalledWith(setActiveTab(1));
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error during AU resume, falling back to legacy bookmark',
      { status: undefined },
      'auManager',
    );
  });

  it('uses the first slide when legacy bookmark restoration also fails', async () => {
    const dispatch = jest.fn();
    mockGetStoredProgress.mockRejectedValue({ response: { status: 503 } });
    mockGetSlideState.mockRejectedValue(new Error('No bookmark'));

    await resumeAU(dispatch, { current: false }, auJson);

    expect(dispatch).toHaveBeenLastCalledWith(setActiveTab(0));
    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error in fallback resume - defaulting to first slide',
      { status: undefined },
      'auManager',
    );
  });
});

describe('progressAU', () => {
  const dispatch = jest.fn();
  const getState = jest
    .fn()
    .mockReturnValue({ au: { courseAUProgress: makeProgress() } });

  it('credits only the visited occurrence of a repeated path', async () => {
    const course = { ...auJson, slides: [auJson.slides[0], auJson.slides[0]] };
    const progress = helpers.initializeCourseAUProgress({ auJson: course });
    const state = jest
      .fn()
      .mockReturnValue({ au: { courseAUProgress: progress } });
    const [first, second] = progress.courseStructure.slides;
    expect(first.slideGuid).not.toBe(second.slideGuid);
    expect(progress.progress.totalProgressSteps).toBe(2);

    for (const slide of [first, second]) {
      await progressAU(slide.slideIndex, true, course, dispatch, state);
      recordSlideEngagement(
        slide.slideIndex,
        'dwell_complete',
        course,
        dispatch,
        state,
      );
      for (const handler of [handleSlideViewed, handleSlideEngaged]) {
        expect(handler).toHaveBeenLastCalledWith(
          expect.objectContaining({ slideGuid: slide.slideGuid }),
          dispatch,
          state,
        );
      }
      Object.assign(progress.progress.slideStatus[slide.slideGuid], {
        viewed: true,
        dwellCompleted: true,
      });
      helpers.getSlideChangedStatus(progress, slide.slideGuid);
      expect(helpers.calculateProgressPercentage(progress)).toBe(
        slide === first ? 50 : 100,
      );
      expect(helpers.isAUPassed(progress)).toBe(slide === second);
    }
  });

  it('queues slide navigation with the resolved slide identity', async () => {
    await progressAU(1, true, auJson, dispatch, getState);

    expect(mockHandleSlideViewed).toHaveBeenCalledWith(
      {
        slideGuid: 'second.md',
        slideName: 'Second slide',
        slideNumber: 1,
        makeProgress: true,
        eventType: 'navigation',
      },
      dispatch,
      getState,
    );
  });

  it('does not process navigation in development mode', async () => {
    mockCheckForDevMode.mockReturnValue(true);

    await progressAU(0, true, auJson, dispatch, getState);

    expect(mockHandleSlideViewed).not.toHaveBeenCalled();
  });

  it.each([-1, 2])(
    'ignores an out-of-range slide index (%s)',
    async (index) => {
      await progressAU(index, true, auJson, dispatch, getState);

      expect(mockHandleSlideViewed).not.toHaveBeenCalled();
      expect(mockLogger.warn).toHaveBeenCalledWith(
        'Cannot progress AU because the slide index is out of range',
        { slideIdx: index, totalSlides: 2 },
        'auManager',
      );
    },
  );

  it('logs asynchronous slide update failures', async () => {
    const error = new Error('update failed');
    mockHandleSlideViewed.mockRejectedValueOnce(error);

    await progressAU(0, true, auJson, dispatch, getState);
    await Promise.resolve();

    expect(mockLogger.error).toHaveBeenCalledWith(
      'Error in handleSlideViewed',
      { status: undefined },
      'auManager',
    );
  });
});
