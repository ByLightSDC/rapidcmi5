import {
  type ActivityScore,
  type CourseAU,
  QuestionGrading,
  QuestionResponse,
  QuizCompletionEnum,
  RC5ActivityTypeEnum,
  type SlideActivityStatus,
  SlideActivityType,
} from '@rapid-cmi5/cmi5-build-common';
import Cmi5 from '@xapi/cmi5';

import { refreshLoggingConfig } from '../debug';
import { installFakeClock } from '../delivery/testSupport/fakeClock';
import {
  createFakeStore,
  createStoreClient,
} from '../delivery/testSupport/fakeStore';
import { setCourseAUProgress } from '../redux/auReducer';
import { setActiveTab, startNavigation } from '../redux/navigationReducer';
import { store } from '../redux/store';
import { cmi5Instance } from '../session/cmi5';
import { getActivityStatusKey } from './ActivityStatusKey';
import { progressAU, recordSlideEngagement, resumeAU } from './AuUtils';
import { beginCourseAUProgress } from './CourseAUProgressHelpers';
import { handleActivityScoring } from './LmsStatementManager';

// The package entry loads every editor plugin, which Jest cannot parse. The store
// needs only the reducers.
jest.mock('@rapid-cmi5/ui', () => ({
  config: {},
  commonAppReducer: (state = {}) => state,
  ctfReducer: (state = {}) => state,
}));

const kinds = ['quiz', 'ctf', 'codeRunner', 'scenario', 'consoles'] as const;

interface Activity {
  id: string;
  kind: (typeof kinds)[number];
  completionRequired: 'passed' | 'attempted';
  question: string;
}

interface Slide {
  file: string;
  activity?: Activity;
}

interface Lesson {
  folder: string;
  slides: Slide[];
}

const activityId = 'https://example.com/course';
const longTimeMs = 60_000;

const auJson = ({ folder, slides }: Lesson): CourseAU => ({
  auName: 'Test unit',
  dirPath: folder,
  moveOn: 'CompletedOrPassed',
  slides: slides.map(({ file }, index) => ({
    slideTitle: `Slide ${index + 1}`,
    filepath: `${folder}/${file}`,
  })),
});

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value));

const record = () => {
  const { courseAUProgress } = store.getState().au;
  if (!courseAUProgress) throw new Error('The unit is not loaded');
  return courseAUProgress;
};

const types = {
  quiz: SlideActivityType.QUIZ,
  ctf: SlideActivityType.CTF,
  codeRunner: SlideActivityType.CODE_RUNNER,
  scenario: SlideActivityType.SCENARIO,
  consoles: SlideActivityType.CONSOLES,
};

/** Gives the slides their activities, because the test setup reads no Markdown. */
function beginLesson(lesson: Lesson, unreadable: number[] = []) {
  const blank = beginCourseAUProgress({
    auJson: auJson(lesson),
    unreadableSlides: new Set(unreadable),
  });
  blank.courseStructure.slides.forEach(({ slideGuid, slideIndex }) => {
    const { activity } = lesson.slides[slideIndex];
    if (!activity || unreadable.includes(slideIndex)) return;
    const { id, kind, completionRequired, question } = activity;
    const type = types[kind];
    const hasQuestions = kind === 'quiz' || kind === 'ctf';
    blank.slideActivitiesMeta[slideGuid][id] = {
      type,
      completionRequired,
      passingScore: 80,
      questions: hasQuestions ? [{ cmi5QuestionId: 'q1', question }] : [],
    };
    blank.progress.activityStatus[getActivityStatusKey(slideGuid, id)] = {
      type,
      slideIndex,
      slideGuid,
      completed: false,
      passed: false,
    };
    blank.progress.totalProgressSteps++;
  });
  store.dispatch(setCourseAUProgress(blank));
}

/** A code runner written by hand can hold an empty list. */
const noQuestions = { questions: [] };

/** What an activity hands in for a right or a wrong answer. */
function attempt(
  { id, kind, question }: Activity,
  isRight: boolean,
): ActivityScore {
  if (kind === 'scenario' || kind === 'consoles') {
    return {
      activityType: RC5ActivityTypeEnum[kind],
      activityContent: { uuid: id, name: 'Lab' },
      scoreData: {
        completedTasks: isRight ? 2 : 1,
        totalTasks: 2,
        allCompleted: isRight,
        autoGraderResults: [],
      },
    };
  }
  if (kind === 'codeRunner') {
    return {
      activityType: RC5ActivityTypeEnum.codeRunner,
      activityContent: {
        cmi5QuizId: id,
        title: 'Code',
        description: '',
        evaluator: '',
        student: '',
        programmingLanguage: 'python3',
        languageVersion: '3.12.3',
        ...noQuestions,
      },
      scoreData: { isSuccess: isRight, message: '' },
    };
  }
  return {
    activityType: RC5ActivityTypeEnum[kind],
    activityContent: {
      cmi5QuizId: id,
      title: 'Water',
      passingScore: 80,
      completionRequired: QuizCompletionEnum.Passed,
      questions: [
        {
          question,
          type: QuestionResponse.Number,
          cmi5QuestionId: 'q1',
          typeAttributes: { correctAnswer: 0, grading: QuestionGrading.Exact },
        },
      ],
    },
    scoreData: { allAnswers: [isRight ? 0 : 5] },
  };
}

/** One learner and one LMS. Each launch loads the lesson as it is at that time. */
function startLearner() {
  localStorage.setItem(
    'cmi5-player-logging-config',
    JSON.stringify({ enabled: false }),
  );
  refreshLoggingConfig();
  const clock = installFakeClock();
  const lms = createFakeStore();
  const realFetch = globalThis.fetch;
  const sent: string[] = [];
  globalThis.fetch = (url, init) => {
    const { object, verb } = JSON.parse(String(init?.body ?? '{}'));
    const name = String(verb?.id).split('/').pop() ?? '';
    const isResult = ['completed', 'passed'].includes(name);
    if (isResult && object?.id === activityId) sent.push(name);
    return lms.fetch(url, init);
  };
  const xapi = createStoreClient();
  const launchData = {
    launchMode: 'Normal',
    contextTemplate: { extensions: {}, contextActivities: {} },
  };
  const launchParameters = {
    fetch: 'https://lms.example.com/launch',
    actor: { objectType: 'Agent', mbox: 'mailto:learner@example.com' },
    activityId,
    registration: '11111111-2222-4333-8444-555555555555',
  };
  Object.assign(cmi5Instance, {
    xapi,
    launchData,
    launchParameters,
    initializedDate: new Date(),
    getLaunchData: () => launchData,
    getLaunchParameters: () => launchParameters,
    progress: async () => undefined,
    complete: Cmi5.prototype.complete,
    pass: Cmi5.prototype.pass,
    sendXapiStatement: (statement: Parameters<Cmi5['sendXapiStatement']>[0]) =>
      xapi.sendStatement({ statement }),
  });
  let lesson: Lesson;
  let unreadableSlides: number[] | undefined;

  return {
    lms,
    settle: clock.settle,
    /** The results of the unit that were sent since the last call. */
    results: () => sent.splice(0),
    /** Loads the lesson. A window that is still open brings its own progress. */
    open: async (
      next: Lesson,
      {
        unreadable,
        own,
      }: { unreadable?: number[]; own?: ReturnType<typeof record> } = {},
    ) => {
      lesson = next;
      unreadableSlides = unreadable;
      store.dispatch(setActiveTab(0));
      store.dispatch(startNavigation());
      beginLesson(lesson, unreadable);
      if (own) store.dispatch(setCourseAUProgress(own));
      const resumed = resumeAU(
        store.dispatch,
        { current: false },
        auJson(lesson),
      );
      await clock.settle();
      return resumed;
    },
    /** Opens a slide and stays there until it counts as read. */
    read: async (index: number) => {
      const unit = auJson(lesson);
      store.dispatch(setActiveTab(index));
      await progressAU(index, true, unit, store.dispatch, store.getState);
      await clock.settle();
      recordSlideEngagement(
        index,
        'dwell_complete',
        unit,
        store.dispatch,
        store.getState,
      );
      await clock.settle();
    },
    /** Opens a slide and hands in its activity. */
    answer: async (index: number, isRight: boolean) => {
      await learner.read(index);
      const { slideGuid } = record().courseStructure.slides[index];
      const { activity } = lesson.slides[index];
      if (!activity) throw new Error('The slide has no activity');
      await Promise.all([
        handleActivityScoring(
          {
            activityData: attempt(activity, isRight),
            slideGuid,
            slideIndex: index,
          },
          store.dispatch,
          store.getState,
        ),
        clock.advance(longTimeMs),
      ]);
    },
    /** Loads the lesson once more, as it was the last time. */
    reopen: () => learner.open(lesson, { unreadable: unreadableSlides }),
    end: async () => {
      lms.disconnectAll();
      await clock.settle();
      globalThis.fetch = realFetch;
      clock.restore();
    },
  };
}

type Results = Record<string, SlideActivityStatus>;

/** Changes the results in the stored record. */
function editStored(edit: (results: Results) => Results) {
  const stored = learner.lms.storedProgress();
  if (!stored) throw new Error('There is no stored record');
  const { progress, ...others } = copy(stored) as unknown as {
    progress: { activityStatus: Results };
  };
  const activityStatus = edit(progress.activityStatus);
  learner.lms.seedProgress(activityId, {
    ...others,
    progress: { ...progress, activityStatus },
  });
}

/** Older players find a result only under the path of a slide in the lesson. */
async function withOldPlayer(lesson: Lesson, work: () => Promise<void>) {
  const paths = auJson(lesson).slides.map(({ filepath }) => filepath);
  let hidden: Results = {};
  editStored((results) => {
    const isHidden = ([, { slideGuid }]: [string, SlideActivityStatus]) =>
      !paths.includes(slideGuid);
    const all = Object.entries(results);
    hidden = Object.fromEntries(all.filter(isHidden));
    return Object.fromEntries(all.filter((entry) => !isHidden(entry)));
  });
  await learner.open(lesson);
  await work();
  // A store that merges every level still holds what the player did not find.
  if (mergesEveryLevel) editStored((results) => ({ ...hidden, ...results }));
}

let learner: ReturnType<typeof startLearner>;
let mergesEveryLevel = false;

const lessonOf = (...slides: Slide[]): Lesson => ({
  folder: 'net/intro',
  slides,
});
const text = (file: string): Slide => ({ file });
const quiz = (file: string, changes: Partial<Activity> = {}): Slide => ({
  file,
  activity: {
    id: 'water',
    kind: 'quiz',
    completionRequired: 'passed',
    question: 'At how many degrees Celsius does water freeze?',
    ...changes,
  },
});
/** The usual lesson, whose activity is on the slide with this file. */
const withQuiz = (file: string, changes?: Partial<Activity>) =>
  lessonOf(text('a.md'), quiz(file, changes), text('z.md'));
const anyAttempt = { kind: 'ctf', completionRequired: 'attempted' } as const;

const before = withQuiz('q.md');
const renamed = withQuiz('r.md');
const renamedAgain = withQuiz('s.md');

/** Reads the first slide and passes the activity on the second one. */
async function passQuiz(lesson = before) {
  await learner.open(lesson);
  await learner.read(0);
  await learner.read(1);
  await learner.answer(1, true);
}
async function finishLesson() {
  await passQuiz();
  await learner.read(2);
  expect(learner.results()).toEqual(['passed']);
}
/** Passes the quiz, and stores other results than this player would. */
async function passWithRecord(
  lesson: Lesson,
  edit: (status: SlideActivityStatus) => object,
) {
  await passQuiz();
  editStored((results) =>
    Object.fromEntries(
      Object.entries(results).map(([key, status]) => [
        key,
        { ...status, ...edit(status) } as SlideActivityStatus,
      ]),
    ),
  );
  await learner.open(lesson);
}

/** Even a comparison with it fails. */
const unreadableText = { toString: 0 };

const first = { id: 'first' };
const second = { id: 'second' };
const third = { id: 'third' };
const sameTitles = lessonOf(
  text('a.md'),
  quiz('q.md', first),
  quiz('q-2.md', second),
  text('z.md'),
);
const threeSameTitles = lessonOf(
  text('a.md'),
  quiz('q.md', first),
  quiz('q-2.md', second),
  quiz('q-3.md', third),
  text('z.md'),
);
const twins = lessonOf(text('a.md'), quiz('q.md'), quiz('p.md'), text('z.md'));

interface Shown {
  percent: number;
  /** The slides that count, by their position. */
  slides: number[];
  /** The result of each activity, by the file of its slide. */
  results: Record<string, 'passed' | 'failed' | 'none'>;
  /** The results of the unit that the player sent. */
  sent?: string[];
}
interface Case {
  steps: () => Promise<unknown>;
  shows: Shown;
  /** Where a store that merges every level leads to something else. */
  showsWhenEveryLevelMerges?: Shown;
}

const kept = (file: string): Shown => ({
  percent: 75,
  slides: [0, 1],
  results: { [file]: 'passed' },
});
const notTaken = (file: string): Shown => ({
  percent: 25,
  slides: [0],
  results: { [file]: 'none' },
});
const failed = (file: string): Shown => ({
  percent: 25,
  slides: [0],
  results: { [file]: 'failed' },
});

const renames = Object.fromEntries(
  kinds.flatMap((kind): Array<[string, Case]> => {
    const changes = {
      kind,
      completionRequired: kind === 'ctf' ? 'attempted' : 'passed',
    } as const;
    const open = (file: string) => learner.open(withQuiz(file, changes));
    return [
      [
        `a slide with the activity ${kind} is renamed`,
        {
          steps: async () => {
            await passQuiz(withQuiz('q.md', changes));
            await open('r.md');
          },
          shows: kept('r.md'),
        },
      ],
      [
        `a slide with the activity ${kind} is renamed twice`,
        {
          steps: async () => {
            await passQuiz(withQuiz('q.md', changes));
            await open('r.md');
            await open('s.md');
          },
          shows: kept('s.md'),
        },
      ],
    ];
  }),
);

const cases: Record<string, Case> = {
  ...renames,
  'the first of two slides with the same title is deleted': {
    steps: async () => {
      await learner.open(sameTitles);
      await learner.read(0);
      for (const index of [1, 2]) {
        await learner.read(index);
        await learner.answer(index, true);
      }
      await learner.open(withQuiz('q.md', second));
    },
    shows: kept('q.md'),
  },
  'the first of three slides with the same title is deleted': {
    steps: async () => {
      await learner.open(threeSameTitles);
      await learner.read(0);
      for (const index of [1, 2, 3]) {
        await learner.read(index);
        await learner.answer(index, true);
      }
      await learner.open(
        lessonOf(
          text('a.md'),
          quiz('q.md', second),
          quiz('q-2.md', third),
          text('z.md'),
        ),
      );
    },
    shows: {
      percent: 83,
      slides: [0, 1, 2],
      results: { 'q.md': 'passed', 'q-2.md': 'passed' },
    },
  },
  'only the deleted one of two slides with the same title was passed': {
    steps: async () => {
      await learner.open(sameTitles);
      await learner.read(0);
      await learner.answer(1, true);
      await learner.open(withQuiz('q.md', second));
    },
    shows: notTaken('q.md'),
  },
  'the learner never opened the first of two slides with the same title': {
    steps: async () => {
      await learner.open(sameTitles);
      await learner.read(0);
      await learner.read(2);
      await learner.answer(2, true);
      await learner.open(withQuiz('q.md', second));
    },
    shows: notTaken('q.md'),
  },
  'the quiz moves to a slide that was opened': {
    steps: async () => {
      await passQuiz();
      await learner.open(lessonOf(quiz('a.md'), text('q.md'), text('z.md')));
    },
    shows: kept('a.md'),
  },
  'the quiz moves to a slide that was never opened': {
    steps: async () => {
      await passQuiz();
      await learner.open(lessonOf(text('a.md'), text('q.md'), quiz('z.md')));
    },
    shows: { percent: 50, slides: [0, 1], results: { 'z.md': 'none' } },
  },
  'the quiz moves to a new slide and its old slide stays': {
    steps: async () => {
      await passQuiz();
      await learner.open(
        lessonOf(text('a.md'), text('q.md'), quiz('new.md'), text('z.md')),
      );
    },
    shows: { percent: 40, slides: [0, 1], results: { 'new.md': 'none' } },
  },
  'the quiz moves to an opened slide and its old slide is deleted': {
    steps: async () => {
      await passQuiz();
      await learner.open(lessonOf(quiz('a.md'), text('z.md')));
    },
    shows: { percent: 67, slides: [0], results: { 'a.md': 'passed' } },
  },
  'the quiz moves to a slide never opened and its old slide is deleted': {
    steps: async () => {
      await passQuiz();
      await learner.open(lessonOf(text('a.md'), quiz('z.md')));
    },
    shows: { percent: 33, slides: [0], results: { 'z.md': 'none' } },
  },
  'the first save of an import renames every slide': {
    steps: async () => {
      await passQuiz(
        lessonOf(text('slide_01.md'), quiz('slide_02.md'), text('slide_03.md')),
      );
      await learner.open(
        lessonOf(text('start.md'), quiz('water.md'), text('end.md')),
      );
    },
    shows: { percent: 50, slides: [1], results: { 'water.md': 'passed' } },
  },
  'the lesson and the slide are renamed together': {
    steps: async () => {
      await passQuiz();
      await learner.open({ ...renamed, folder: 'net/start' });
    },
    shows: kept('r.md'),
  },
  'the slide is renamed and gets its old name back': {
    steps: async () => {
      await passQuiz();
      await learner.open(renamed);
      await learner.open(before);
    },
    shows: kept('q.md'),
  },
  'an older player stored a failure under the new path': {
    steps: async () => {
      await passQuiz();
      await withOldPlayer(renamed, () => learner.answer(1, false));
      await learner.open(renamed);
    },
    shows: failed('r.md'),
  },
  // A reset is stored as an activity without a result.
  'an older player stored no result or a reset under the new path': {
    steps: async () => {
      await passQuiz();
      await withOldPlayer(renamed, () => learner.read(0));
      await learner.open(renamed);
    },
    shows: notTaken('r.md'),
  },
  'the second rename follows a failure with an older player': {
    steps: async () => {
      await passQuiz();
      await withOldPlayer(renamed, () => learner.answer(1, false));
      await learner.open(renamedAgain);
    },
    shows: failed('s.md'),
    showsWhenEveryLevelMerges: notTaken('s.md'),
  },
  'the second rename follows a visit without a result in an older player': {
    steps: async () => {
      await passQuiz();
      await withOldPlayer(renamed, () => learner.read(0));
      await learner.open(renamedAgain);
    },
    shows: notTaken('s.md'),
  },
  'a failure under the new path has an earlier time than the pass': {
    steps: async () => {
      await passQuiz();
      await learner.open(renamed);
      editStored((results) =>
        Object.fromEntries(
          Object.entries(results).map(([key, status]) => {
            if (!key.includes('r.md')) return [key, status];
            const completedAt = '2020-01-01T00:00:00.000Z';
            const failure = { passed: false, meetsCriteria: false };
            return [key, { ...status, ...failure, completedAt }];
          }),
        ),
      );
      await learner.open(renamedAgain);
    },
    shows: failed('s.md'),
    showsWhenEveryLevelMerges: notTaken('s.md'),
  },
  'a retake after the rename fails': {
    steps: async () => {
      await passQuiz();
      await learner.open(renamed);
      await learner.answer(1, false);
      await learner.open(renamed);
    },
    shows: kept('r.md'),
  },
  'a retake between two renames fails': {
    steps: async () => {
      await passQuiz();
      await learner.open(renamed);
      await learner.answer(1, false);
      await learner.open(renamedAgain);
      // The pass is the first one, and the score is the one of the last attempt.
      const [status] = Object.values(record().progress.activityStatus);
      expect(status).toMatchObject({
        score: { raw: 0 },
        passedScore: { raw: 100 },
      });
    },
    shows: kept('s.md'),
  },
  'a retake between two renames passes': {
    steps: async () => {
      await passQuiz();
      await learner.open(renamed);
      await learner.answer(1, true);
      await learner.open(renamedAgain);
    },
    shows: kept('s.md'),
    // Two passes with the same id look like two activities.
    showsWhenEveryLevelMerges: notTaken('s.md'),
  },
  'the learner only failed before the rename': {
    steps: async () => {
      await learner.open(before);
      await learner.read(0);
      await learner.answer(1, false);
      await learner.open(renamed);
    },
    shows: failed('r.md'),
  },
  'a failed attempt was enough for the activity before the rename': {
    steps: async () => {
      await learner.open(withQuiz('q.md', anyAttempt));
      await learner.read(0);
      await learner.answer(1, false);
      await learner.open(withQuiz('r.md', anyAttempt));
    },
    shows: { ...failed('r.md'), percent: 75, slides: [0, 1] },
  },
  'a failed attempt was enough for the activity before two renames': {
    steps: async () => {
      await learner.open(withQuiz('q.md', anyAttempt));
      await learner.read(0);
      await learner.answer(1, false);
      await learner.open(withQuiz('r.md', anyAttempt));
      await learner.open(withQuiz('s.md', anyAttempt));
    },
    shows: { ...failed('s.md'), percent: 75, slides: [0, 1] },
  },
  'two passed activities in the record have the id': {
    steps: async () => {
      await learner.open(twins);
      await learner.read(0);
      await learner.answer(1, true);
      await learner.answer(2, true);
      await learner.open(renamed);
    },
    shows: notTaken('r.md'),
  },
  'a passed activity and one without a result have the id': {
    steps: async () => {
      await learner.open(twins);
      await learner.read(0);
      await learner.answer(1, true);
      await learner.open(renamed);
    },
    shows: notTaken('r.md'),
  },
  'a failed activity and one that was passed later have the id': {
    steps: async () => {
      await learner.open(twins);
      await learner.read(0);
      await learner.answer(2, false);
      await learner.answer(1, true);
      await learner.open(renamed);
    },
    shows: notTaken('r.md'),
  },
  'two activities on new slides of the lesson have the id': {
    steps: async () => {
      await passQuiz();
      await learner.open(
        lessonOf(text('a.md'), quiz('r.md'), quiz('s.md'), text('z.md')),
      );
    },
    shows: {
      percent: 17,
      slides: [0],
      results: { 'r.md': 'none', 's.md': 'none' },
    },
  },
  'a copy of the slide has the id too': {
    steps: async () => {
      await passQuiz();
      await learner.open(
        lessonOf(text('a.md'), quiz('q.md'), quiz('s.md'), text('z.md')),
      );
    },
    shows: {
      percent: 50,
      slides: [0, 1],
      results: { 'q.md': 'passed', 's.md': 'none' },
    },
  },
  'an activity of another kind has the id on a new slide': {
    steps: async () => {
      await passQuiz();
      await learner.open(withQuiz('r.md', anyAttempt));
    },
    shows: notTaken('r.md'),
  },
  'an activity of another kind has the id on the same slide': {
    steps: async () => {
      await passQuiz();
      await learner.open(withQuiz('q.md', anyAttempt));
    },
    shows: kept('q.md'),
  },
  'all slides of a finished unit are renamed': {
    steps: async () => {
      await finishLesson();
      await learner.open(lessonOf(text('b.md'), quiz('r.md'), text('y.md')));
    },
    shows: { percent: 100, slides: [1], results: { 'r.md': 'passed' } },
  },
  'the quiz slide of a finished unit is renamed': {
    steps: async () => {
      await finishLesson();
      await learner.open(renamed);
    },
    shows: { ...kept('r.md'), percent: 100, slides: [0, 1, 2] },
  },
  'the only unread slide goes with the rename, and passed is sent because the learner finished all that is left':
    {
      steps: async () => {
        await passQuiz();
        await learner.open(lessonOf(text('a.md'), quiz('r.md')));
      },
      shows: { ...kept('r.md'), percent: 100, sent: ['passed'] },
    },
  'the last slide is read after the rename, and passed is sent because the learner finished every slide':
    {
      steps: async () => {
        await passQuiz();
        await learner.open(renamed);
        expect(learner.results()).toEqual([]);
        await learner.read(2);
      },
      shows: {
        ...kept('r.md'),
        percent: 100,
        slides: [0, 1, 2],
        sent: ['passed'],
      },
    },
  'an unread slide replaces another one with the rename': {
    steps: async () => {
      await passQuiz();
      await learner.open(lessonOf(text('a.md'), quiz('r.md'), text('new.md')));
    },
    shows: kept('r.md'),
  },
  'the old slide cannot be read and a new slide has the id': {
    steps: async () => {
      await passQuiz();
      await learner.open(
        lessonOf(text('a.md'), text('q.md'), quiz('n.md'), text('z.md')),
        { unreadable: [1] },
      );
    },
    shows: {
      percent: 50,
      slides: [0, 1],
      results: { 'q.md': 'passed', 'n.md': 'none' },
    },
  },
  'the old slide cannot be read and an opened slide has the id': {
    steps: async () => {
      await passQuiz();
      await learner.open(lessonOf(quiz('a.md'), text('q.md'), text('z.md')), {
        unreadable: [1],
      });
    },
    shows: {
      percent: 40,
      slides: [1],
      results: { 'a.md': 'none', 'q.md': 'passed' },
    },
  },
  'the renamed slide cannot be read at the first opening': {
    steps: async () => {
      await passQuiz();
      await learner.open(renamed, { unreadable: [1] });
      await learner.read(0);
      await learner.open(renamed);
    },
    shows: notTaken('r.md'),
  },
  'a window with the old lesson passes after a failure in the renamed one': {
    steps: async () => {
      await learner.open(before);
      await learner.read(0);
      const own = copy(record());
      await learner.open(renamed);
      await learner.answer(1, false);
      await learner.open(before, { own });
      await learner.answer(1, true);
      await learner.open(renamed);
    },
    shows: kept('r.md'),
    showsWhenEveryLevelMerges: failed('r.md'),
  },
  // The save of the window with the old lesson replaces the later failure. Nothing
  // in the record tells of it any more.
  'a window with the old lesson replaces a later failure, and passed is sent because that window finished the unit':
    {
      steps: async () => {
        await learner.open(before);
        await learner.read(0);
        await learner.answer(1, true);
        const own = copy(record());
        await withOldPlayer(renamed, () => learner.answer(1, false));
        await learner.open(before, { own });
        await learner.read(2);
        expect(learner.results()).toEqual(['passed']);
        await learner.open(renamed);
      },
      shows: { ...kept('r.md'), percent: 100, slides: [0, 1, 2] },
      showsWhenEveryLevelMerges: {
        ...failed('r.md'),
        percent: 100,
        slides: [0, 2],
      },
    },
  'a retake fails in one of two windows with the renamed lesson': {
    steps: async () => {
      await passQuiz();
      await learner.open(renamed);
      const own = copy(record());
      await learner.answer(1, false);
      await learner.open(renamed, { own });
      await learner.open(renamed);
    },
    shows: kept('r.md'),
  },
  'a quiz with the id that older editors gave is renamed': {
    steps: async () => {
      await passQuiz(withQuiz('q.md', { id: 'quiz' }));
      await learner.open(withQuiz('r.md', { id: 'quiz' }));
    },
    shows: kept('r.md'),
  },
  'a CTF with the id that older editors gave is renamed': {
    steps: async () => {
      await passQuiz(withQuiz('q.md', { ...anyAttempt, id: 'quiz' }));
      await learner.open(withQuiz('r.md', { ...anyAttempt, id: 'quiz' }));
    },
    shows: kept('r.md'),
  },
  'another quiz has the id that older editors gave': {
    steps: async () => {
      await passQuiz(withQuiz('q.md', { id: 'quiz' }));
      await learner.open(
        withQuiz('r.md', { id: 'quiz', question: 'What is ice?' }),
      );
    },
    shows: notTaken('r.md'),
  },
  'a converted quiz makes way for another one with the same fixed id': {
    steps: async () => {
      await passQuiz(withQuiz('q.md', { id: 'COL' }));
      await learner.open(withQuiz('r.md', { id: 'COL', question: 'Why?' }));
    },
    shows: notTaken('r.md'),
  },
  'two quizzes of the lesson have the id that older editors gave': {
    steps: async () => {
      const open = (file: string) =>
        learner.open(
          lessonOf(
            text('a.md'),
            quiz(file, { id: 'quiz' }),
            quiz('p.md', { id: 'quiz' }),
            text('z.md'),
          ),
        );
      await open('q.md');
      await learner.read(0);
      await learner.read(1);
      await learner.answer(1, true);
      await open('r.md');
    },
    shows: {
      percent: 17,
      slides: [0],
      results: { 'r.md': 'none', 'p.md': 'none' },
    },
  },
  // It has no question that tells it from another code runner.
  'a code runner with the id that older editors gave is renamed': {
    steps: async () => {
      const old = {
        kind: 'codeRunner',
        id: 'code-runner-activity-1',
      } as const;
      await passQuiz(withQuiz('q.md', old));
      await learner.open(withQuiz('r.md', old));
    },
    shows: notTaken('r.md'),
  },
  'the question changes with the rename': {
    steps: async () => {
      await passQuiz();
      await learner.open(withQuiz('r.md', { question: 'What is ice?' }));
    },
    shows: kept('r.md'),
  },
  'the record cannot be read until the learner failed the renamed quiz': {
    steps: async () => {
      await passQuiz();
      learner.lms.answerAll('read', 500);
      await learner.open(renamed);
      await learner.answer(1, false);
      learner.lms.acceptAgain('read');
      await learner.read(0);
    },
    shows: failed('r.md'),
  },
  'the record of a renamed quiz cannot be read at first': {
    steps: async () => {
      await passQuiz();
      learner.lms.answerAll('read', 500);
      await learner.open(renamed);
      learner.lms.acceptAgain('read');
      await learner.read(0);
    },
    shows: kept('r.md'),
  },
  'the record does not tell the kind of the activity': {
    steps: () => passWithRecord(renamed, () => ({ type: undefined })),
    shows: kept('r.md'),
  },
  'the record holds no times': {
    steps: () =>
      passWithRecord(renamed, () => ({
        completedAt: undefined,
        passedAt: undefined,
      })),
    shows: kept('r.md'),
  },
  'the time of the result is not a text': {
    steps: () =>
      passWithRecord(renamed, () => ({ completedAt: unreadableText })),
    shows: notTaken('r.md'),
  },
  'the time of the pass is not a text': {
    steps: () => passWithRecord(renamed, () => ({ passedAt: unreadableText })),
    shows: notTaken('r.md'),
  },
  'the path of the result is not a text': {
    steps: () => passWithRecord(renamed, () => ({ slideGuid: unreadableText })),
    shows: notTaken('r.md'),
  },
  'the record holds neither the kind nor a time that is a text': {
    steps: () =>
      passWithRecord(renamed, () => ({
        type: undefined,
        completedAt: unreadableText,
      })),
    shows: notTaken('r.md'),
  },
  // The next five have no rename. They show what a rename has to keep.
  // The player starts anew when it cannot restore a record.
  'the time of the result is not a text and no slide is renamed': {
    steps: () =>
      passWithRecord(before, () => ({ completedAt: unreadableText })),
    shows: { percent: 0, slides: [], results: { 'q.md': 'none' } },
  },
  'a retake fails and no slide is renamed': {
    steps: async () => {
      await passQuiz();
      await learner.open(before);
      await learner.answer(1, false);
      await learner.open(before);
    },
    shows: kept('q.md'),
  },
  'the only unread slide goes without a rename, and passed is sent because the learner finished all that is left':
    {
      steps: async () => {
        await passQuiz();
        await learner.open(lessonOf(text('a.md'), quiz('q.md')));
      },
      shows: { ...kept('q.md'), percent: 100, sent: ['passed'] },
    },
  'a failed attempt is enough and no slide is renamed': {
    steps: async () => {
      const lesson = withQuiz('q.md', anyAttempt);
      await learner.open(lesson);
      await learner.read(0);
      await learner.answer(1, false);
      await learner.open(lesson);
    },
    shows: { ...failed('q.md'), percent: 75, slides: [0, 1] },
  },
  'the record cannot be read until the learner failed, without a rename': {
    steps: async () => {
      await passQuiz();
      learner.lms.answerAll('read', 500);
      await learner.open(before);
      await learner.answer(1, false);
      learner.lms.acceptAgain('read');
      await learner.read(0);
    },
    shows: kept('q.md'),
  },
};

/** What the learner sees, and what the player sent since the last call. */
function shown(): Shown {
  const { courseStructure, progress } = record();
  const { slideStatus, activityStatus } = progress;
  return {
    percent: progress.auProgress,
    slides: courseStructure.slides.flatMap(({ slideGuid, slideIndex }) =>
      slideStatus[slideGuid].completed ? [slideIndex] : [],
    ),
    results: Object.fromEntries(
      Object.entries(activityStatus).map(([key, status]) => {
        const { slideGuid, passed, completed } = status;
        // Other code finds a result by its name, which starts with the slide.
        expect(key.startsWith(getActivityStatusKey(slideGuid, ''))).toBe(true);
        const file = slideGuid.split('/').pop() ?? '';
        return [file, passed ? 'passed' : completed ? 'failed' : 'none'];
      }),
    ),
    sent: learner.results(),
  };
}

describe.each([
  ['the top level only', false],
  ['every level', true],
])('a pass in a store that merges %s, when', (_name, everyLevel) => {
  beforeEach(() => {
    mergesEveryLevel = everyLevel;
    learner = startLearner();
    if (everyLevel) learner.lms.mergeEveryLevel();
  });
  afterEach(() => learner.end());

  it.each(Object.entries(cases))(
    '%s',
    async (_case, { steps, shows, showsWhenEveryLevelMerges }) => {
      const expected = (everyLevel && showsWhenEveryLevelMerges) || shows;
      await steps();
      expect(shown()).toEqual({ sent: [], ...expected });

      // The next opening finds the same credit and sends nothing again.
      const stored = copy(record().progress.activityStatus);
      await learner.reopen();
      expect(record().progress.activityStatus).toMatchObject(stored);
      expect(learner.results()).toEqual([]);
    },
  );
});
