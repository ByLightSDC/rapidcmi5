import {
  type CourseAU,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';

import { refreshLoggingConfig } from '../debug';
import {
  createFakeStore,
  createStoreClient,
} from '../delivery/testSupport/fakeStore';
import { cmi5Instance } from '../session/cmi5';
import { getActivityStatusKey } from './ActivityStatusKey';
import {
  beginCourseAUProgress,
  getCourseAUProgressFromLRS,
  mergeRestoredProgress,
} from './CourseAUProgressHelpers';

// The package entry loads every editor plugin, which Jest cannot parse. The store
// needs only the reducers.
jest.mock('@rapid-cmi5/ui', () => ({
  config: {},
  commonAppReducer: (state = {}) => state,
  ctfReducer: (state = {}) => state,
}));

/**
 * The author changes the slides of a lesson, with and without a rename. A slide
 * counts only when the learner opened a slide with the same path in the lesson. The
 * result of a quiz also counts on another path, when one quiz has the id both times.
 */
const activityId = 'https://example.com/course';
const oldFolder = 'net/intro';
const folders: Array<[string, string]> = [
  ['without a rename', oldFolder],
  ['with a rename', 'net/start'],
];
const realFetch = globalThis.fetch;
let lms: ReturnType<typeof createFakeStore>;

beforeAll(() => {
  localStorage.setItem(
    'cmi5-player-logging-config',
    JSON.stringify({ enabled: false }),
  );
  refreshLoggingConfig();
});
beforeEach(() => {
  lms = createFakeStore();
  globalThis.fetch = lms.fetch;
  Object.assign(cmi5Instance, {
    xapi: createStoreClient(),
    getLaunchParameters: () => ({
      actor: { objectType: 'Agent', mbox: 'mailto:learner@example.com' },
      activityId,
      registration: 'registration-id',
    }),
  });
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

/** A file that starts with a slash lies in the course, outside the lesson folder. */
const toPath = (folder: string, file: string) =>
  file.startsWith('/') ? file.slice(1) : `${folder}/${file}`;
const toFile = (folder: string, path: string) =>
  path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : `/${path}`;

/** Loads the lesson. Every file "t.md" holds a quiz, and all have the same id. */
function load(folder: string, files: string[]) {
  const auJson: CourseAU = {
    auName: 'Test unit',
    dirPath: folder,
    slides: files.map((file) => ({
      slideTitle: file,
      filepath: toPath(folder, file),
    })),
  };
  const blank = beginCourseAUProgress({ auJson });
  for (const { slideGuid, slideIndex } of blank.courseStructure.slides) {
    if (!slideGuid.endsWith('/t.md')) continue;
    const type = SlideActivityType.QUIZ;
    blank.slideActivitiesMeta[slideGuid]['q'] = {
      type,
      completionRequired: 'passed',
    };
    blank.progress.activityStatus[getActivityStatusKey(slideGuid, 'q')] = {
      type,
      slideIndex,
      slideGuid,
      completed: false,
      passed: false,
    };
  }
  return blank;
}

/** Stores a visit to the lesson in which the learner finished these slides. */
function storeVisit(files: string[], opened: string[]) {
  const { progress, lastUpdated, version } = load(oldFolder, files);
  const isOpened = (slideGuid: string) =>
    opened.includes(toFile(oldFolder, slideGuid));
  const done = { completed: true, passed: true };
  for (const [slideGuid, status] of Object.entries(progress.slideStatus)) {
    if (isOpened(slideGuid)) Object.assign(status, { viewed: true, ...done });
  }
  for (const status of Object.values(progress.activityStatus)) {
    if (isOpened(status.slideGuid)) {
      Object.assign(status, { ...done, meetsCriteria: true });
    }
  }
  lms.seedProgress(activityId, { progress, lastUpdated, version });
}

/** Opens the lesson and returns the slides and quizzes that count. */
async function openLesson(folder: string, files: string[]) {
  const blank = load(folder, files);
  const stored = await getCourseAUProgressFromLRS(activityId);
  if (!stored) throw new Error('There is no stored record');
  const { progress } = mergeRestoredProgress(blank, stored);
  return {
    slides: Object.entries(progress.slideStatus).flatMap(
      ([slideGuid, status]) =>
        status.viewed || status.completed || status.passed
          ? [toFile(folder, slideGuid)]
          : [],
    ),
    quizzes: Object.values(progress.activityStatus).flatMap((status) =>
      status.completed || status.passed
        ? [toFile(folder, status.slideGuid)]
        : [],
    ),
    isFinished: progress.auCompleted || progress.auPassed,
    percent: progress.auProgress,
  };
}

const edits: Array<[string, string[], string[], string[]]> = [
  // The name, the files before and after, and the slides that count then.
  ['nothing changed', ['a.md', 't.md'], ['a.md', 't.md'], ['a.md', 't.md']],
  ['a slide is added', ['a.md'], ['a.md', 'b.md'], ['a.md']],
  ['a slide is removed', ['a.md', 'b.md'], ['b.md'], ['b.md']],
  ['a slide is replaced', ['a.md', 'b.md'], ['a.md', 'c.md'], ['a.md']],
  [
    'a quiz is moved out of a folder',
    ['a.md', 'b/t.md'],
    ['a.md', 't.md'],
    ['a.md', 't.md'],
  ],
  ['all slides are replaced', ['a.md', 'b.md'], ['c.md', 'd.md'], []],
  [
    'the order is changed',
    ['a.md', 't.md'],
    ['t.md', 'a.md'],
    ['t.md', 'a.md'],
  ],
  [
    'a slide is moved into a folder',
    ['a.md', 'b.md'],
    ['p/a.md', 'b.md'],
    ['b.md'],
  ],
  [
    'a slide is moved out of a folder',
    ['p/a.md', 'b.md'],
    ['a.md', 'b.md'],
    ['b.md'],
  ],
  [
    'all slides are moved out of a folder',
    ['p/a.md', 'p/t.md'],
    ['a.md', 't.md'],
    ['t.md'],
  ],
  ['the only slide has a new one with its file name', ['p/a.md'], ['a.md'], []],
  ['a folder is renamed', ['p/a.md', 'b.md'], ['q/a.md', 'b.md'], ['b.md']],
  [
    'one of two slides with one file name is removed',
    ['p/t.md', 'q/t.md'],
    ['q/t.md'],
    ['q/t.md'],
  ],
  [
    'a slide gets a file name that another folder has',
    ['p/a.md'],
    ['p/a.md', 'q/a.md'],
    ['p/a.md'],
  ],
  [
    'a folder has the name of the old lesson',
    ['intro/a.md', 'b.md'],
    ['a.md', 'b.md'],
    ['b.md'],
  ],
];

describe.each(folders)('%s', (_name, folder) => {
  it.each(edits)('%s', async (_edit, files, next, expected) => {
    storeVisit(files, files);
    const { slides, quizzes, isFinished } = await openLesson(folder, next);
    expect(slides).toEqual(expected);
    expect(quizzes).toEqual(expected.filter((file) => file.endsWith('t.md')));
    expect(isFinished).toBe(expected.length === next.length);
  });

  it('only what the learner opened comes back', async () => {
    const files = ['a.md', 't.md', 'p/a.md', 'p/t.md'];
    storeVisit(files, ['t.md', 'p/a.md']);
    expect(await openLesson(folder, files)).toEqual({
      slides: ['t.md', 'p/a.md'],
      quizzes: ['t.md'],
      isFinished: false,
      percent: 50,
    });
  });
});

describe('slides that lie outside the lesson folder', () => {
  const shared = ['/lib/pool/a.md', '/lib/pool/t.md'];

  it.each(folders)('come back %s', async (_name, folder) => {
    storeVisit(shared, shared);
    const { slides, quizzes } = await openLesson(folder, shared);
    expect(slides).toEqual(shared);
    expect(quizzes).toEqual(['/lib/pool/t.md']);
  });

  it.each(folders)(
    'give the result of their quiz to a new file in the lesson folder %s',
    async (_name, folder) => {
      storeVisit(shared, shared);
      const next = ['/lib/pool/a.md', 't.md'];
      const { slides, quizzes } = await openLesson(folder, next);
      expect(slides).toEqual(next);
      expect(quizzes).toEqual(['t.md']);
    },
  );
});

it('for all small sets of slides, only opened slides and a moved quiz count', async () => {
  const paths = ['s.md', 't.md', 'a/s.md', 'a/t.md', 'b/s.md'];
  const sets = Array.from({ length: 2 ** paths.length - 1 }, (_, number) =>
    paths.filter((_path, bit) => (number + 1) & (2 ** bit)),
  );
  const isQuiz = (file: string) => file.endsWith('t.md');
  const wrong: string[] = [];
  let compared = 0;
  for (const files of sets) {
    storeVisit(files, files);
    for (const next of sets) {
      const isMoved = [files, next].every((s) => s.filter(isQuiz).length === 1);
      const expected = next.filter(
        (file) => files.includes(file) || (isMoved && isQuiz(file)),
      );
      const results = [];
      for (const [, folder] of folders) {
        results.push(JSON.stringify(await openLesson(folder, next)));
        const { slides, quizzes } = JSON.parse(results[results.length - 1]);
        const isRight =
          String(slides) === String(expected) &&
          String(quizzes) === String(expected.filter(isQuiz));
        if (!isRight) wrong.push(`${folder}: ${files} to ${next}: ${slides}`);
        compared++;
      }
      // The percentage and the result are the same with and without the rename.
      if (results[0] !== results[1]) wrong.push(`${files} to ${next}`);
    }
  }
  expect(wrong).toEqual([]);
  expect(compared).toBe(2 * 31 * 31);
});
