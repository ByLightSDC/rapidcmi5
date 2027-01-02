import { act, fireEvent, render, renderHook } from '@testing-library/react';
import { AppNotificationsProvider, defaultCourseData } from '@rapid-cmi5/ui';
import { CourseChat } from './CourseChat';
import { AssistantChat } from './AssistantChat';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import courseBuilder from '../../state/store/courseBuilderReducer';
import repoManager from '../../state/store/repoManagerReducer';
import { fakeAssistants } from './test/fakeAssistants';
import { useAssistantChat } from './useAssistantChat';
import { useConversationKey, useLesson, type Request } from './useLesson';
import { type CourseEntry, useLessonFlow } from './useLessonFlow';

// The normal preset replaces the Markdown parser. These cases use the real lesson checks.
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  ...jest.requireActual('@rapid-cmi5/cmi5-build-common'),
  ...jest
    .requireActual('../../bugCases/editorBundle.spec.helper')
    .loadEditor(
      "export { createLessonDraft, getStoredActivities, countPicturesWithoutText, LessonOutlineSchema, blockGuide } from '@rapid-cmi5/cmi5-build-common'",
    ),
}));

const lab = {
  name: 'Read a map',
  uuid: '86995590-aec8-4438-a42e-34398020c304',
};
const outline = {
  title: 'Maps',
  goal: 'Read a map',
  slides: [
    { title: 'Where is north?', goal: 'Read a compass' },
    { title: 'A walk', goal: 'Follow a route', practice: 'lab' as const },
  ],
};

function setup(courseStart?: CourseEntry) {
  const store = configureStore({ reducer: { courseBuilder, repoManager } });
  const { fake, api } = fakeAssistants();
  const { result, rerender } = renderHook(
    (folder: string | null) => {
      const key = useConversationKey(
        folder ? { repoPath: 'first', basePath: folder } : null,
        folder === 'new-folder' ? 'maps' : undefined,
      );
      const chat = useAssistantChat(api, null);
      const lesson = useLesson();
      const flow = useLessonFlow({
        chat,
        courseStart,
        lesson,
        assistant: 'claude',
        take: () => 'selected words',
        giveBack: jest.fn(),
        choose: jest.fn(),
        focus: jest.fn(),
      });
      return { flow, lesson, key };
    },
    {
      initialProps: 'maps' as string | null,
      wrapper: ({ children }) => <Provider store={store}>{children}</Provider>,
    },
  );
  const receive = async (data: Omit<Request, 'answer' | 'requestId'>) =>
    act(async () => {
      const answer = await result.current.lesson.receive({
        ...data,
        answer: 'one',
        requestId: 'request',
      });
      expect(answer.isError ? answer.text : '').toBe('');
    });
  const topic = async () => {
    act(() => result.current.flow.begin('lesson'));
    act(() => result.current.flow.start('Build a lesson on maps'));
    await act(async () => result.current.flow.chooseLab(lab.name, lab));
    await act(async () => result.current.flow.start('Walk one mile north.'));
  };
  const write = async () => {
    await topic();
    await receive({ outline });
    act(() => fake.tell({ type: 'finished' }));
    act(() => result.current.flow.restart());
    await act(async () => result.current.flow.write());
  };
  const sent = () => fake.calls.filter(([call]) => call === 'send').at(-1)?.[2];
  return { result, fake, rerender, receive, sent, topic, write };
}

it('keeps arriving slides with no mounted slide editor, through a rename and a temporarily closed file', async () => {
  const { result, rerender, receive, write } = setup();
  await write();
  const first = result.current.key;
  await receive({ number: 1, markdown: 'Face north.' });
  rerender(null);
  expect(result.current.key).toBe(first);
  rerender('new-folder');
  expect(result.current.key).toBe(first);
  await receive({ number: 2, markdown: 'Use the compass.\n\n:::lab\n:::' });
  expect(result.current.lesson.finished).toEqual([0, 1]);
});

it('separates copies of a course in the same project and different projects', () => {
  const { result, rerender } = renderHook(
    (source: { repoPath: string; basePath: string }) =>
      useConversationKey(source),
    { initialProps: { repoPath: 'first', basePath: 'maps' } },
  );
  const first = result.current;
  rerender({ repoPath: 'first', basePath: 'copy' });
  expect(result.current).not.toBe(first);
  const copy = result.current;
  rerender({ repoPath: 'second', basePath: 'copy' });
  expect(result.current).not.toBe(copy);
});

it.each(['Try again', 'Use Codex', 'New chat'])(
  'keeps a failed request with its lab instructions on %s',
  async (action) => {
    const { result, fake, topic, sent } = setup();
    await topic();
    const before = sent();
    act(() =>
      fake.tell({
        type: 'failed',
        isOver: true,
        problem: { kind: 'limitReached', message: 'Limit' },
      }),
    );
    expect(result.current.flow.canAsk).toBe(true);
    if (action === 'New chat') {
      act(() => result.current.flow.restart());
      expect(result.current.flow.draft).toContain('Build a lesson on maps');
      expect(result.current.flow.draft).toContain('Walk one mile north.');
      expect(result.current.lesson.lab).toBeUndefined();
    } else {
      await act(async () =>
        action === 'Try again'
          ? result.current.flow.tryAgain()
          : result.current.flow.askOther('codex'),
      );
      expect(fake.calls.filter(([call]) => call === 'send')).toHaveLength(2);
      expect(sent()).toEqual(before);
    }
  },
);

it('changes the lab twice without losing its steps, and answers questions beside the draft', async () => {
  const { result, fake, write, sent, receive } = setup();
  await write();
  expect(JSON.stringify(sent())).toContain('Walk one mile north.');
  await receive({ number: 1, markdown: 'Face north.' });
  await receive({ number: 2, markdown: 'Find the coast.\n\n:::lab\n:::' });
  for (const text of ['Shorten it', 'Make it friendlier']) {
    act(() => fake.tell({ type: 'finished' }));
    act(() => result.current.lesson.change(1));
    await act(async () => result.current.flow.start(text));
    expect(JSON.stringify(sent())).toContain('Walk one mile north.');
    expect(JSON.stringify(sent())).toContain('Find the coast.');
    expect(JSON.stringify(sent())).not.toContain(lab.uuid);
    await receive({ number: 2, markdown: 'Find the coast.\n\n:::lab\n:::' });
  }
  act(() => fake.tell({ type: 'finished' }));
  act(() => result.current.lesson.show(0));
  await act(async () =>
    result.current.flow.start('Is this right for beginners?'),
  );
  expect(JSON.stringify(sent())).toContain('Face north.');
  expect(JSON.stringify(sent())).not.toContain('Change only');
  act(() => result.current.lesson.decline());
  expect(result.current.lesson.declined).toBe(true);
  await act(async () => {
    await result.current.lesson.undo();
  });
  expect(result.current.lesson.brief).toBe('Walk one mile north.');
  expect(result.current.lesson.lab).toEqual(lab);
});

it('sends an ordinary request unchanged with the selection', async () => {
  const { result, sent } = setup();
  const text = 'Write three quiz questions about this lesson';
  await act(async () => result.current.flow.start(text));
  expect(sent()).toEqual({ text, selection: 'selected words' });
});

it('takes a correction in the same reply and protects finished slides on Continue', async () => {
  const { result } = setup();
  const course = () => result.current.lesson.course;
  act(() => course().setItems([{ outline, omitted: [], reviews: {} }]));
  const start = () =>
    act(() => {
      course().startLesson(0);
    });
  const write = async (markdown: string) =>
    act(async () => {
      await course().receive({
        answer: 'one',
        requestId: 'part',
        number: 1,
        markdown,
      });
    });
  start();
  await write('First words.');
  await write('Corrected words.');
  const first = () => course().items[0].draft?.slides[0].markdown;
  expect(first()).toContain('Corrected words.');
  start();
  await write('Overwritten.');
  expect(first()).toContain('Corrected words.');
});

const coursePlan = async () => {
  const all = setup();
  const { result, fake } = all;
  const run = () => result.current.lesson.course;
  const propose = (title: string, previousLesson?: number) =>
    act(async () => {
      const response = await run().receive({
        answer: 'one',
        requestId: title,
        outline: { ...outline, title },
        previousLesson,
        course: true,
      });
      expect(response.isError).toBeFalsy();
    });
  const finish = () => act(() => fake.tell({ type: 'finished' }));
  const limit = () =>
    act(() =>
      fake.tell({
        type: 'failed',
        isOver: true,
        problem: { kind: 'limitReached', message: 'Limit' },
      }),
    );
  const say = (text: string) =>
    act(async () => result.current.flow.start(text));
  act(() => result.current.flow.begin('course'));
  await say('Build a course on maps');
  await say('About 2 hours');
  await propose('North');
  await propose('South');
  return { ...all, run, propose, finish, limit, say };
};

it('uses the new project as the destination only for its first course', async () => {
  const starter = defaultCourseData.blocks[0].aus[0];
  const { result } = setup({ starter, request: '' });
  const run = () => result.current.lesson.course;
  await act(async () => result.current.flow.start('Build a course on maps'));
  expect(run().accepted).toBe(true);
  expect(run().starter).toBe(starter);
  act(() => result.current.flow.restart());
  act(() => result.current.flow.begin('course'));
  await act(async () => result.current.flow.start('Build a course on rivers'));
  expect(run().accepted).toBe(false);
  expect(run().starter).toBeUndefined();
});

it('replaces an interrupted plan when the other assistant finishes', async () => {
  const { result, run, propose, finish, limit } = await coursePlan();
  limit();
  expect(run().items).toEqual([]);
  await act(async () => result.current.flow.askOther('codex'));
  await propose('North');
  await propose('South');
  finish();
  expect(run().items.map((i) => i.outline.title)).toEqual(['North', 'South']);
});

it('answers questions about slides and carries lab choices through a completed revision only', async () => {
  const { run, propose, finish, limit, say, sent } = await coursePlan();
  finish();
  act(() => {
    run().patch(0, { lab });
    run().patch(1, { placeholder: true });
  });
  const before = run().items;
  await say('Which lesson is the hardest?');
  expect(JSON.stringify(sent())).not.toContain('Plan a whole course');
  expect(JSON.stringify(sent())).toContain('Where is north?');
  expect(JSON.stringify(sent())).not.toContain(lab.uuid);
  finish();
  expect(run().items).toBe(before);
  await say('Reverse the lessons');
  await propose('South');
  expect(run().items).toBe(before);
  await propose('North');
  finish();
  expect(run().items[0].placeholder).toBe(true);
  expect(run().items[1].lab).toEqual(lab);
  const revised = run().items;
  await say('Add East');
  await propose('East');
  limit();
  expect(run().items).toBe(revised);
});

it('returns to ordinary chat after the last lesson is declined', async () => {
  const { run, finish, say, sent } = await coursePlan();
  finish();
  act(() => {
    run().setStage('writing');
    run().patch(0, { declined: true });
    run().patch(1, { declined: true });
  });
  const text = 'Write one more lesson on rivers';
  await say(text);
  expect(sent()).toEqual({ text, selection: 'selected words' });
  expect(run().pending).toBe(false);
});

it('counts refused slides, continues the course and sends the reason when retrying', async () => {
  const { run, finish, result, sent } = await coursePlan();
  finish();
  const write = (number: number, markdown: string) =>
    act(async () => {
      await run().receive({
        answer: 'one',
        requestId: 'slide',
        number,
        markdown,
      });
    });
  act(() => result.current.flow.conversation.write(0, 'Write it'));
  await write(1, 'Use the compass.');
  await write(2, 'Walk north.');
  await write(2, 'Keep walking.');
  finish();
  expect(run().items[0].reviews[1]?.failures).toBe(2);
  expect(run().turn?.index).toBe(1);
  await act(async () => undefined);
  finish();
  expect(run().turn).toBeUndefined();
  const reason = run().items[0].draft?.slides[1].problems[0];
  expect(reason).toBeTruthy();
  await act(async () =>
    result.current.flow.conversation.write(0, 'Try again', 1),
  );
  expect(JSON.stringify(sent())).toContain(reason);
  await write(2, 'Walk north.\n\n:::lab\n:::');
  expect(run().items[0].reviews[1]?.failures).toBeUndefined();
});

it('sends the selected message to the other assistant after a settled course', async () => {
  const { result, run, finish, limit, say, fake } = await coursePlan();
  finish();
  act(() => {
    run().setStage('writing');
    run().patch(0, { declined: true });
    run().patch(1, { declined: true });
  });
  const text = 'Explain this slide';
  await say(text);
  limit();
  await act(async () => result.current.flow.askOther('codex'));
  expect(fake.calls.slice(-2)).toEqual([
    ['start', 'codex'],
    ['send', 'conversation-2', { text, selection: 'selected words' }],
  ]);
  act(() =>
    fake.tell({
      type: 'failed',
      isOver: true,
      problem: { kind: 'connectionLost', message: 'Disconnected' },
    }),
  );
  expect(result.current.flow.canAsk).toBe(false);
});

it('retries the approved lesson without replacing its finished slides', async () => {
  const { result, fake, write, receive, sent } = setup();
  await write();
  await receive({ number: 1, markdown: 'Face north.' });
  const prompt = sent();
  act(() =>
    fake.tell({
      type: 'failed',
      isOver: true,
      problem: { kind: 'limitReached', message: 'Limit' },
    }),
  );
  await act(async () => result.current.flow.askOther('codex'));
  expect(fake.calls.slice(-2)).toEqual([
    ['start', 'codex'],
    ['send', 'conversation-3', prompt],
  ]);
  await act(async () => {
    const response = await result.current.lesson.receive({
      answer: 'new',
      requestId: 'repeat',
      number: 1,
      markdown: 'Replacement.',
    });
    expect(response.isError).toBe(true);
  });
  await receive({ number: 2, markdown: 'Walk north.\n\n:::lab\n:::' });
  expect(result.current.lesson.finished).toEqual([0, 1]);
});

it('resumes the interrupted course lesson with the other assistant', async () => {
  const { result, run, finish, limit, sent, fake } = await coursePlan();
  finish();
  await act(async () => result.current.flow.conversation.write(0, 'Write it'));
  const prompt = sent();
  limit();
  await act(async () => result.current.flow.askOther('codex'));
  expect(fake.calls.slice(-2)).toEqual([
    ['start', 'codex'],
    ['send', 'conversation-3', prompt],
  ]);
  expect(run().turn?.index).toBe(0);
  await act(async () => {
    await run().receive({
      answer: 'new',
      requestId: 'one',
      number: 1,
      markdown: 'Use a compass.',
    });
    await run().receive({
      answer: 'new',
      requestId: 'two',
      number: 2,
      markdown: 'Walk north.\n\n:::lab\n:::',
    });
  });
  finish();
  expect(run().turn?.index).toBe(1);
});

it.each(['stopped', 'declined', 'applied in part', 'left out'])(
  'offers steps for the finished lesson when the next is %s',
  async (outcome) => {
    const { result, run, finish, fake } = await coursePlan();
    finish();
    const write = (number: number, markdown: string) =>
      act(async () => {
        await run().receive({
          answer: 'one',
          requestId: 'part',
          number,
          markdown,
        });
      });
    await act(async () =>
      result.current.flow.conversation.write(0, 'Write it'),
    );
    await write(1, 'Use the compass.');
    await write(2, 'Walk north.\n\n:::lab\n:::');
    finish();
    await write(1, 'Return home.');
    act(() => fake.tell({ type: 'stopped' }));
    act(() => {
      if (outcome === 'declined') run().patch(1, { declined: true });
      if (outcome === 'applied in part')
        run().patch(1, { applied: defaultCourseData.blocks[0].aus[0] });
      if (outcome === 'left out') run().view(1).toggle(0);
    });
    const page = () => (
      <CourseChat
        run={run()}
        conversation={result.current.flow.conversation}
        onDiscard={result.current.flow.discardPlan}
        working={false}
        busy={false}
        onShow={jest.fn()}
        onSettings={jest.fn()}
      />
    );
    const view = render(page());
    expect(view.getAllByRole('button', { name: 'Add the steps' })).toHaveLength(
      1,
    );
    expect(view.queryByText('The course is ready to review.') !== null).toBe(
      outcome === 'declined' || outcome === 'applied in part',
    );
    if (outcome === 'stopped') {
      fireEvent.click(view.getByText('Add the steps'));
      await act(async () => result.current.flow.start('Walk north.'));
      act(() => fake.tell({ type: 'stopped' }));
      view.rerender(page());
      expect(view.getByText('Add the steps')).toBeTruthy();
    }
  },
);

it('keeps the lab and slides in place when only the titles change', async () => {
  const { run, propose, finish, say } = await coursePlan();
  finish();
  act(() => {
    run().patch(0, { lab });
    run().patch(1, { placeholder: true });
  });
  await say('Use shorter titles');
  await propose('Up');
  await propose('Down');
  finish();
  expect(run().items).toMatchObject([
    { outline: { title: 'Up', slides: outline.slides }, lab },
    { outline: { title: 'Down', slides: outline.slides }, placeholder: true },
  ]);
});

it('matches a revised lesson by the position sent before considering its title', async () => {
  const { run, propose, finish, say, sent } = await coursePlan();
  finish();
  act(() => run().patch(1, { lab }));
  await say('Move the second lesson first and call both North');
  expect(JSON.stringify(sent())).toContain('previousLesson');
  await propose('North', 2);
  await propose('North', 1);
  finish();
  expect(run().items.map((item) => item.lab)).toEqual([lab, undefined]);
});

it('does not copy a moved lesson’s lab onto its replacement', async () => {
  const { run, propose, finish, say } = await coursePlan();
  finish();
  act(() => run().patch(0, { lab }));
  await say('Replace South with East and put East first');
  await propose('East');
  await propose('North');
  finish();
  expect(run().items.map((item) => item.lab)).toEqual([undefined, lab]);
});

it('keeps the lab question open when a different slide needs a retry', async () => {
  const { result, run, finish, say } = await coursePlan();
  finish();
  act(() => run().change({ lesson: 1, slide: 1, steps: true }));
  await act(async () =>
    result.current.flow.conversation.write(
      0,
      'Leave the question out',
      0,
      'Leave the faulty question out and keep the other questions.',
    ),
  );
  expect(run().items[0].brief).toBeUndefined();
  finish();
  await say('Walk one mile north.');
  expect(run().items[1].brief).toBe('Walk one mile north.');
  expect(run().changing).toBeUndefined();
});

it('keeps the lab warning through a stop and a refusal until the slide is accepted', async () => {
  const { result, write, fake, receive } = setup();
  await write();
  act(() => result.current.lesson.setBrief(undefined));
  await receive({ number: 2, markdown: 'Read the map.\n\n:::lab\n:::' });
  act(() => fake.tell({ type: 'finished' }));
  const addSteps = async () => {
    act(() => result.current.flow.addSteps());
    await act(async () => result.current.flow.start('Walk north.'));
  };
  await addSteps();
  act(() => fake.tell({ type: 'stopped' }));
  const { api } = fakeAssistants();
  const page = () => (
    <AppNotificationsProvider>
      <AssistantChat
        api={api}
        isOpen
        lesson={result.current.lesson}
        edit={null}
        onShowEdit={jest.fn()}
      />
    </AppNotificationsProvider>
  );
  const view = render(page());
  await view.findByRole('button', { name: 'Add the steps' });
  await addSteps();
  await act(async () => {
    const refused = await result.current.lesson.receive({
      answer: 'one',
      requestId: 'retry',
      number: 2,
      markdown: 'No lab block.',
    });
    expect(refused.isError).toBe(true);
  });
  view.rerender(page());
  expect(view.getByText('Add the steps')).toBeTruthy();
  await receive({ number: 2, markdown: 'Walk north.\n\n:::lab\n:::' });
  view.rerender(page());
  expect(view.queryByText('Add the steps')).toBeNull();
});

it('does not take a slide edit for the lab steps of a single lesson', async () => {
  const { result, write, fake } = setup();
  await write();
  act(() => {
    fake.tell({ type: 'finished' });
    result.current.lesson.setBrief(undefined);
  });
  act(() => result.current.flow.addSteps());
  act(() => result.current.lesson.change(0));
  await act(async () => result.current.flow.start('Use a shorter title'));
  expect(result.current.lesson.brief).toBeUndefined();
});

it.each(['lesson', 'course'])(
  'discards an unwritten %s and asks only after edits',
  async (kind) => {
    const { result } = setup();
    const propose = () =>
      act(() => {
        const { lesson } = result.current;
        if (kind === 'lesson') lesson.setPlan(outline);
        else {
          lesson.course.setItems([{ outline, omitted: [], reviews: {} }]);
          lesson.course.setStage('plan');
          lesson.course.accept(true);
        }
      });
    propose();
    const { api } = fakeAssistants();
    const page = () => (
      <AppNotificationsProvider>
        <AssistantChat
          api={api}
          isOpen
          lesson={result.current.lesson}
          edit={null}
          onShowEdit={jest.fn()}
        />
      </AppNotificationsProvider>
    );
    const view = render(page());
    const click = (name: string) =>
      fireEvent.click(view.getByRole('button', { name }));
    await view.findByRole('button', { name: 'Write it' });
    click('New chat');
    click('Discard plan');
    view.rerender(page());
    expect(view.getByText('Write a lesson')).toBeTruthy();
    expect(view.queryByRole('dialog')).toBeNull();

    propose();
    view.rerender(page());
    click(kind === 'lesson' ? 'Add slide' : 'Add lesson');
    view.rerender(page());
    click('Discard plan');
    click('Cancel');
    expect(
      view.getByLabelText(kind === 'lesson' ? 'Slide title' : 'Lesson title'),
    ).toBeTruthy();
    click('Discard plan');
    click('Discard');
    view.rerender(page());
    expect(view.getByText('Build a course')).toBeTruthy();
  },
);

it('asks for a course topic without offering slide edits in a new project', async () => {
  const { result } = setup();
  const { api } = fakeAssistants();
  const view = render(
    <AppNotificationsProvider>
      <AssistantChat
        api={api}
        isOpen
        lesson={result.current.lesson}
        courseStart={{
          starter: defaultCourseData.blocks[0].aus[0],
          request: '',
        }}
        slide={{ mark: 1, key: 'intro' }}
        edit={null}
        onShowEdit={jest.fn()}
      />
    </AppNotificationsProvider>,
  );
  await view.findByDisplayValue('Build a course on');
  expect(view.queryByText('Make this slide easier to read')).toBeNull();
  expect(view.getByText('What should the course cover?')).toBeTruthy();
});

it('keeps Applied without Undo once a hand edit prevents undoing a lesson', async () => {
  const { result } = setup();
  const { api } = fakeAssistants();
  const applied = defaultCourseData.blocks[0].aus[0];
  const chat = (undoable: typeof result.current.lesson.undoable) => (
    <AppNotificationsProvider>
      <AssistantChat
        api={api}
        isOpen
        lesson={{ ...result.current.lesson, applied, undoable }}
        edit={null}
        onShowEdit={jest.fn()}
      />
    </AppNotificationsProvider>
  );
  const view = render(chat([[applied]]));
  await view.findByRole('button', { name: 'Undo' });
  view.rerender(chat([]));
  expect(view.getByText('Applied')).toBeTruthy();
  expect(view.queryByRole('button', { name: 'Undo' })).toBeNull();
});

it('offers short and long courses and lets the author leave the length open', async () => {
  const { result } = setup();
  act(() => result.current.flow.begin('course'));
  await act(async () => result.current.flow.start('Build a course on maps'));
  const { api } = fakeAssistants();
  const view = render(
    <AppNotificationsProvider>
      <AssistantChat
        api={api}
        isOpen
        lesson={result.current.lesson}
        edit={null}
        onShowEdit={jest.fn()}
      />
    </AppNotificationsProvider>,
  );
  for (const name of ['30 minutes', '1 hour', '2 hours', 'You decide']) {
    expect(await view.findByRole('button', { name })).toBeTruthy();
  }
});

it('plans independent practice and keeps graded answers out of the slides', async () => {
  const { result, finish, sent } = await coursePlan();
  const plan = JSON.stringify(sent());
  finish();
  await act(async () => result.current.flow.conversation.write(0, 'Write it'));
  const lesson = JSON.stringify(sent());
  expect(plan).toContain('independent practice');
  expect(lesson).toContain('Each question must stand alone');
  expect(lesson).toContain('Keep graded answers out of all slide text');
});

it('keeps the explanation of wrong choices out of a review box', async () => {
  const { result, finish, sent } = await coursePlan();
  finish();
  await act(async () => result.current.flow.conversation.write(0, 'Write it'));
  expect(JSON.stringify(sent())).toContain(
    'never add a review box or rule out wrong choices',
  );
});
