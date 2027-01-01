import { act, renderHook } from '@testing-library/react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import courseBuilder from '../../state/store/courseBuilderReducer';
import repoManager from '../../state/store/repoManagerReducer';
import { fakeAssistants } from './test/fakeAssistants';
import { useAssistantChat } from './useAssistantChat';
import { useConversationKey, useLesson, type Request } from './useLesson';
import { useLessonFlow } from './useLessonFlow';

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

function setup() {
  const store = configureStore({ reducer: { courseBuilder, repoManager } });
  const { fake, api } = fakeAssistants();
  const { result, rerender } = renderHook(
    (folder: string | null) => {
      const key = useConversationKey(
        folder
          ? {
              repoPath: 'first',
              basePath: folder,
              renamedFrom: folder === 'new-folder' ? 'maps' : undefined,
            }
          : null,
      );
      const chat = useAssistantChat(api, null);
      const lesson = useLesson();
      const flow = useLessonFlow({
        chat,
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
  const propose = (title: string) =>
    act(async () => {
      const response = await run().receive({
        answer: 'one',
        requestId: title,
        outline: { ...outline, title },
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
