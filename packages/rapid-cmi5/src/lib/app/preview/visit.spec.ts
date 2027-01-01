import {
  QuizContentSchemaZod,
  CTFContentSchema,
  RC5ActivityTypeEnum,
  type CourseAU,
  type CourseData,
  getActivityStatusKey,
} from '@rapid-cmi5/cmi5-build-common';
import { loadEditor } from '../../bugCases/editorBundle.spec.helper';
import type { Dispatch } from '@reduxjs/toolkit';

// The editor test setup replaces the parser. These cases need the real activity metadata.
const { previewLessons, visitLesson } = loadEditor<typeof import('./visit')>(
  "export * from '../app/preview/visit';",
);

const question = {
  cmi5QuizId: 'water',
  completionRequired: 'passed',
  passingScore: 70,
  questions: [
    {
      question: 'Which lake?',
      cmi5QuestionId: 'q',
      type: 'freeResponse',
      typeAttributes: { correctAnswer: 'Garda', grading: 'exact' },
    },
  ],
};
const quiz = QuizContentSchemaZod.parse(question);
const flag = CTFContentSchema.parse(question);
const page = (content: string, index: number) => ({
  slideTitle: 'Water',
  filepath: index + '.md',
  content,
});
const au = (...pages: string[]): CourseAU => ({
  auName: 'Lakes',
  dirPath: 'lakes',
  slides: pages.map(page),
});
const lesson = au('First', 'Second');
const visit = () => visitLesson(lesson, (action) => action);
const activity = (kind: 'quiz' | 'ctf', content: object) =>
  ':::' + kind + '\n```json\n' + JSON.stringify(content) + '\n```\n:::';

it('shows just the open draft even with repeated lesson names', () => {
  const course: CourseData = {
    courseTitle: 'Water',
    courseId: 'water',
    courseDescription: '',
    blocks: [{ blockName: 'One', aus: [lesson, lesson] }],
  };
  const before = JSON.stringify(course);
  const list = previewLessons(
    course,
    { block: 0, lesson: 1, slide: 1 },
    'Draft',
  );
  expect(list.map((item) => item.au.slides.map((s) => s.content))).toEqual([
    ['First', 'Second'],
    ['First', 'Draft'],
  ]);
  expect(list.map((item) => item.start)).toEqual([0, 1]);
  expect(JSON.stringify(course)).toBe(before);
});
it('credits a read page by dwell or by scroll while a fresh visit starts empty', () => {
  const first = visit();
  first.view(1);
  expect(first.get().progress.auProgress).toBe(0);
  first.engage(1, 'dwell_complete');
  expect(first.get().progress.auProgress).toBe(50);
  first.view(0);
  first.engage(0, 'scroll_complete');
  expect(first.get().progress).toMatchObject({
    auProgress: 100,
    auPassed: true,
    auCompleted: true,
  });
  expect(visit().get().progress.auProgress).toBe(0);
});
it.each([RC5ActivityTypeEnum.quiz, RC5ActivityTypeEnum.ctf])(
  'keeps earned %s credit after a lower attempt without giving credit for reading',
  (activityType) => {
    const kind = activityType === RC5ActivityTypeEnum.quiz ? 'quiz' : 'ctf';
    const activityContent = kind === 'quiz' ? quiz : flag;
    const course = au(activity(kind, activityContent));
    const before = JSON.stringify(course);
    const session = visitLesson(course, (action) => action);
    session.view(0);
    session.engage(0, 'scroll_complete');
    expect(session.get().progress.auProgress).toBe(0);
    const answer = (text: string) =>
      session.submit(0, {
        activityType,
        activityContent,
        scoreData: { allAnswers: [text] },
      });
    answer('Como');
    expect(session.get().progress.slideStatus['0.md'].failed).toBe(true);
    answer('Garda');
    expect(session.get().progress.auProgress).toBe(100);
    answer('Como');
    expect(
      session.get().progress.activityStatus[
        getActivityStatusKey('0.md', 'water')
      ],
    ).toMatchObject({
      passed: true,
      passedScore: { raw: 100 },
      score: { raw: 0 },
    });
    expect(session.get().progress.auPassed).toBe(true);
    expect(JSON.stringify(course)).toBe(before);
  },
);
it('retains answers by slide within one visit only', async () => {
  const first = visit();
  const state = { slideNumber: 0, quizId: 'water', answers: ['Garda'] };
  const type = RC5ActivityTypeEnum.quiz;
  first.setActivityCache(type, state);
  expect(await first.getActivityCache(type, state)).toEqual(state);
  expect(
    await first.getActivityCache(type, { ...state, slideNumber: 1 }),
  ).toBeNull();
  expect(await visit().getActivityCache(type, state)).toBeNull();
});

describe('the results that the learner sees', () => {
  let shown: { type: string; payload?: unknown }[];
  const show: Dispatch = (action) => {
    shown.push(action);
    return action;
  };
  const start = (...pages: string[]) => visitLesson(au(...pages), show);
  const answer = (
    session: ReturnType<typeof start>,
    index: number,
    text: string,
  ) =>
    session.submit(index, {
      activityType: RC5ActivityTypeEnum.quiz,
      activityContent: quiz,
      scoreData: { allAnswers: [text] },
    });
  const messages = () =>
    shown.filter(({ type }) => type.endsWith('/queueProgressToast'));
  const lessons = () =>
    shown.filter(({ type }) => type.endsWith('/setUnitResult'));
  beforeEach(() => {
    shown = [];
  });

  it('completes a survey without a grade, even alongside a scored quiz', () => {
    const survey = QuizContentSchemaZod.parse({
      ...question,
      title: 'Thoughts',
      cmi5QuizId: 'thoughts',
      questions: [
        {
          ...question.questions[0],
          typeAttributes: { grading: 'none', correctAnswer: '' },
        },
      ],
    });
    const poll = activity('quiz', survey);
    const respond = (session: ReturnType<typeof start>) => {
      session.view(0);
      session.submit(0, {
        activityType: RC5ActivityTypeEnum.quiz,
        activityContent: survey,
        scoreData: { allAnswers: ['Good'] },
      });
    };
    const alone = start(poll);
    respond(alone);
    expect(alone.get().progress.auProgress).toBe(100);
    expect(lessons()[0].payload).toMatchObject({
      scoredActivityCount: 0,
      gradePercent: undefined,
    });
    const both = start(
      [
        poll,
        activity('quiz', {
          ...quiz,
          title: 'Lakes',
          completionRequired: 'attempted',
        }),
      ].join('\n\n'),
    );
    respond(both);
    answer(both, 0, 'Como');
    expect(lessons()[1].payload).toMatchObject({
      scoredActivityCount: 1,
      gradePercent: 0,
      activities: [
        { title: 'Thoughts', scoreLabel: 'Complete' },
        { title: 'Lakes', scoreLabel: '0%' },
      ],
    });
  });
  it('are the grade of each attempt and the lesson result once', () => {
    const session = start(activity('quiz', quiz));
    session.view(0);
    answer(session, 0, 'Como');
    expect(messages()).toHaveLength(1);
    expect(messages()[0].payload).toMatchObject({
      severity: 'warning',
      message: expect.stringContaining('you scored 0%, and 70% is needed'),
    });
    expect(lessons()).toEqual([]);
    answer(session, 0, 'Garda');
    expect(messages()[1].payload).toMatchObject({
      severity: 'success',
      message: expect.stringContaining('you scored 100%. You needed 70%.'),
    });
    expect(lessons()).toHaveLength(1);
    expect(lessons()[0].payload).toMatchObject({
      outcome: 'passed',
      auTitle: 'Lakes',
      gradePercent: 100,
      scoredActivityCount: 1,
    });
    answer(session, 0, 'Como');
    expect(messages()[2].payload).toMatchObject({
      message: expect.stringContaining('Your earlier pass still counts'),
    });
    expect(lessons()).toHaveLength(1);
  });

  it('are shown when reading the last page completes the lesson', () => {
    const session = start('First', 'Second');
    session.view(0);
    session.engage(0, 'scroll_complete');
    expect(lessons()).toEqual([]);
    session.view(1);
    session.engage(1, 'dwell_complete');
    expect(lessons()).toHaveLength(1);
    expect(messages()).toEqual([]);
  });

  it('leave out a grade that arrives after the page was left', () => {
    const session = start(activity('quiz', quiz), 'Second');
    session.view(0);
    session.view(1);
    answer(session, 0, 'Garda');
    expect(messages()).toEqual([]);
    expect(session.get().progress.slideStatus['0.md'].passed).toBe(true);
  });
});
