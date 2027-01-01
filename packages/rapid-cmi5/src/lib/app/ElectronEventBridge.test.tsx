import { configureStore } from '@reduxjs/toolkit';
import { act, cleanup, render } from '@testing-library/react';
import { type PropsWithChildren, useContext } from 'react';
import { Provider } from 'react-redux';

import { AuthorError } from '../services/course/authorError';
import { slideChangedMessage } from '../services/course/messages';
import { RC5Context } from '../state/course/RC5Context';
import courseBuilder, {
  addASlide,
  deleteSlide,
  navigateSlide,
  openCourse,
  countFileChange,
  endFileChange,
  raiseCourseRevision,
  updateDirtyDisplay,
} from '../state/store/courseBuilderReducer';
import repoManager, { setCurrentRepo } from '../state/store/repoManagerReducer';
import { ElectronEventsBridge } from './ElectronEventBridge';
import type { SuggestedEdit } from './hostOptions';
import { HostOptionsProvider } from './HostOptionsContext';

// The editor test setup replaces the parser that reads a suggested text, so
// that part is bundled with the real one.
jest.mock('@rapid-cmi5/cmi5-build-common', () => ({
  ...jest.requireActual('@rapid-cmi5/cmi5-build-common'),
  ...jest
    .requireActual('../bugCases/editorBundle.spec.helper')
    .loadEditor("export { storeBlocks } from '@rapid-cmi5/cmi5-build-common'"),
}));

// The spec stands in for the text editor of the slide and for the main process.
// The store and all that decides about an edit are the real ones.

const source = { repoPath: '/projects/training', basePath: 'alpha' };
const course = () => ({
  courseTitle: 'Alpha',
  courseId: 'https://example.com/alpha',
  blocks: [
    {
      blockName: 'Block',
      aus: [
        {
          auName: 'Lesson',
          slides: ['one', 'two'].map((name) => ({
            // Two slides of a lesson can have the same title.
            slideTitle: 'Harbor',
            filepath: `alpha/lesson/${name}.md`,
            content: name,
          })),
        },
      ],
    },
  ],
});

const createStore = () =>
  configureStore({
    reducer: { courseBuilder, repoManager },
    middleware: (getDefault) => getDefault({ serializableCheck: false }),
  });

type Reply = Record<string, unknown> & { ok: boolean; error?: string };

let store: ReturnType<typeof createStore>;
let text: string | undefined;
let hasCrashed: boolean;
let card: SuggestedEdit | null;
let listener: ((edit: SuggestedEdit | null) => void) | undefined;
let settle: jest.Mock;
let replaceText: jest.Mock;
let checkText: jest.Mock;
let spellText: jest.Mock;
let handlers: Map<string, (data: object) => unknown>;
let send: jest.Mock;
const originalEvents = window.electronEvents;

const Slide = ({ children }: PropsWithChildren) => (
  <RC5Context.Provider
    value={{
      ...useContext(RC5Context),
      getMarkdownData: () => text,
      hasEditorCrashed: () => hasCrashed,
      settleSlideFields: settle,
      replaceSlideText: replaceText,
      checkSlideText: checkText,
      spellSlideText: spellText,
    }}
  >
    {children}
  </RC5Context.Provider>
);

const open = () =>
  // The app makes a new source object with each read of a course.
  store.dispatch(
    openCourse({ courseData: course() as never, source: { ...source } }),
  );
const start = () =>
  render(
    <Provider store={store}>
      <HostOptionsProvider value={{ onSuggestedEditChange: listener }}>
        <Slide>
          <ElectronEventsBridge />
        </Slide>
      </HostOptionsProvider>
    </Provider>,
  );

async function ask(channel: string, data: object = {}): Promise<Reply> {
  await act(async () => {
    await handlers.get(channel)?.({ requestId: 'id', ...data });
  });
  const [answered, reply] = send.mock.lastCall ?? [];
  expect(answered).toBe(`${channel}:done`);
  expect(reply.requestId).toBe('id');
  return reply;
}
const read = () => ask('slide:readCurrent');
const suggest = (markdown: string, expectedRevision: unknown) =>
  ask('slide:suggest', { markdown, expectedRevision });
const readAndSuggest = async (markdown = 'Bay') =>
  suggest(markdown, (await read()).revision);
const press = (button: 'apply' | 'undo' | 'close') =>
  act(async () => {
    card?.[button]();
  });
const change = (work: () => void) =>
  act(async () => {
    work();
    jest.advanceTimersByTime(500);
  });

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  text = 'Harbor';
  hasCrashed = false;
  card = null;
  listener = (edit) => (card = edit);
  settle = jest.fn(async () => ({ status: 'settled' }));
  replaceText = jest.fn(async (next: string) => {
    text = next;
    store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
    return { status: 'replaced', text: next };
  });
  spellText = jest.fn((given: string) => given);
  checkText = jest.fn((next: string) =>
    next === text ? { status: 'unchanged' } : { status: 'ready', text: next },
  );
  handlers = new Map();
  send = jest.fn();
  window.electronEvents = {
    send,
    on: (channel: string, handler: (data: never) => unknown) => {
      handlers.set(channel, handler as (data: object) => unknown);
      return () => undefined;
    },
  } as never;
  store = createStore();
  store.dispatch(setCurrentRepo('training'));
  open();
});

afterEach(() => {
  window.electronEvents = originalEvents;
  jest.useRealTimers();
  jest.restoreAllMocks();
});

describe('a request of the assistant', () => {
  it('can only read the course and suggest an edit', () => {
    start();
    expect([...handlers.keys()].sort()).toEqual([
      'course:outline',
      'slide:read',
      'slide:readCurrent',
      'slide:suggest',
    ]);
  });

  it('tells what the course holds, and where the author is', async () => {
    start();
    const { revision } = await read();
    const slides = [
      { place: '1.1.1', slide: 'Harbor' },
      { place: '1.1.2', slide: 'Harbor' },
    ];
    expect(await ask('course:outline')).toMatchObject({
      ok: true,
      course: 'Alpha',
      lessons: [{ block: 'Block', lesson: 'Lesson', slides }],
      open: { place: '1.1.1', lesson: 'Lesson', slide: 'Harbor', revision },
    });
    text = 'Bay';
    expect((await ask('course:outline')).open).toHaveProperty(
      'revision',
      undefined,
    );
  });

  it('gives any slide by its place, with the text that nobody saved', async () => {
    start();
    text = 'Bay';
    expect(await ask('slide:read', { place: '1.1.1' })).toMatchObject({
      ok: true,
      markdown: 'Bay',
    });
    expect(await ask('slide:read', { place: '1.1.2' })).toMatchObject({
      ok: true,
      markdown: 'two',
    });
    expect(await ask('slide:read', { place: '1.1.3' })).toMatchObject({
      ok: false,
    });
  });

  it('puts nothing on a slide that is not a part of the guide', async () => {
    text = 'Harbor <u>one</u>';
    start();
    const { revision } = await read();
    const refused = await suggest(
      'Bay <u>one</u>\n\n<iframe src="https://example.com" />',
      revision,
    );
    expect(refused.ok).toBe(false);
    expect(refused.error).toMatch(
      /^Line 3: HTML such as <iframe> .*\n.*Only the text inside/,
    );
    expect(card).toBeNull();
    // The same read still counts for the corrected text.
    expect(await suggest('Bay <u>one</u>', revision)).toMatchObject({
      ok: true,
      status: 'waiting',
    });
  });

  it('shows a short quiz as the course stores it', async () => {
    start();
    await readAndSuggest('Bay\n\n:::quiz\n### Deep?\nNumber: 5\n:::');
    expect(card?.after).toMatch(/^Bay\n\n:::quiz\n```json\n/);
    expect(card?.after).toContain('"question": "Deep?"');
  });

  it('gives the text, its place and a new revision with each read', async () => {
    start();
    const first = await read();
    expect(first).toMatchObject({
      ok: true,
      markdown: 'Harbor',
      target: {
        project: 'training',
        course: 'Alpha',
        lesson: 'Lesson',
        slide: 'Harbor',
        place: '1.1.1',
      },
    });
    expect((await read()).revision).not.toBe(first.revision);
  });

  it.each(['slide:readCurrent', 'slide:suggest'])(
    'keeps the details of an error in %s local',
    async (channel) => {
      start();
      const { revision } = await read();
      const error = new Error('Failed at /home/author/course or C:\\Users\\a');
      settle.mockRejectedValue(error);
      const reply = await ask(channel, {
        markdown: 'Bay',
        expectedRevision: revision,
      });
      expect(reply.ok).toBe(false);
      expect(reply.error).toMatch(/^[^/\\]+$/);
      expect(console.error).toHaveBeenCalledWith(expect.any(String), error);
    },
  );

  it.each(['slide:readCurrent', 'slide:suggest'])(
    'tells why %s was refused',
    async (channel) => {
      start();
      const { revision } = await read();
      settle.mockRejectedValue(new AuthorError('A field is open.'));
      expect(
        await ask(channel, { markdown: 'Bay', expectedRevision: revision }),
      ).toEqual({ requestId: 'id', ok: false, error: 'A field is open.' });
    },
  );

  it.each([
    ['slide:suggest', true, 'The slide editor has crashed.'],
    ['slide:readCurrent', false, 'No slide is currently active'],
    ['slide:suggest', false, 'No slide is currently active'],
  ])(
    'tells why %s has no slide when crashed is %s',
    async (channel, crashed, reason) => {
      start();
      const { revision } = await read();
      text = undefined;
      hasCrashed = crashed;
      const reply = await ask(channel, {
        markdown: 'Bay',
        expectedRevision: revision,
      });
      expect(reply).toMatchObject({
        ok: false,
        error: expect.stringContaining(reason),
      });
    },
  );

  it('gives the text that the course holds when the editor has crashed', async () => {
    start();
    // The editor had newer text, which nobody can read any more.
    text = undefined;
    hasCrashed = true;
    store.dispatch(navigateSlide(1));
    expect(await read()).toEqual({
      requestId: 'id',
      ok: true,
      markdown: 'two',
      problem: expect.stringMatching(
        /could not show this slide.*may be missing.*Project Files/,
      ),
      target: {
        project: 'training',
        course: 'Alpha',
        lesson: 'Lesson',
        slide: 'Harbor',
        place: '1.1.2',
      },
      lastSuggestion: undefined,
    });
  });

  it('gives an empty slide when the editor has crashed', async () => {
    const empty = course();
    empty.blocks[0].aus[0].slides[0].content = '';
    store.dispatch(openCourse({ courseData: empty as never, source }));
    text = undefined;
    hasCrashed = true;
    start();
    expect(await read()).toMatchObject({ ok: true, markdown: '' });
  });

  it('has no text to give when the editor has crashed without a slide', async () => {
    const empty = course();
    empty.blocks[0].aus[0].slides = [];
    store.dispatch(openCourse({ courseData: empty as never, source }));
    text = undefined;
    hasCrashed = true;
    start();
    expect(await read()).toMatchObject({
      ok: false,
      error: expect.stringContaining('The slide editor has crashed.'),
    });
  });

  it('takes no edit from a read after a crash, and says how to go on', async () => {
    start();
    text = undefined;
    hasCrashed = true;
    const { revision } = await read();
    expect(await suggest('Bay', revision)).toMatchObject({
      ok: false,
      error: expect.stringMatching(/has crashed.*Project Files.*correct/),
    });
    expect(card).toBeNull();
    expect(replaceText).not.toHaveBeenCalled();

    text = 'Harbor';
    hasCrashed = false;
    expect(await suggest('Bay', revision)).toMatchObject({ ok: false });
    expect(await readAndSuggest()).toMatchObject({ status: 'waiting' });
  });

  it('is refused while no project is open', async () => {
    store = createStore();
    start();
    expect(await read()).toMatchObject({
      ok: false,
      error: expect.stringContaining('No course is currently loaded'),
    });
  });
});

describe('a suggested edit', () => {
  it('waits in the card and changes nothing', async () => {
    start();
    expect(await readAndSuggest()).toEqual({
      requestId: 'id',
      ok: true,
      status: 'waiting',
      slide: 'Harbor',
      hasReplacedEarlier: false,
    });
    expect(card).toMatchObject({
      slideTitle: 'Harbor',
      before: 'Harbor',
      after: 'Bay',
      state: 'waiting',
    });
    await act(async () => jest.advanceTimersByTime(60_000));
    expect(card?.state).toBe('waiting');
    expect(replaceText).not.toHaveBeenCalled();
    expect(text).toBe('Harbor');
  });

  const changes: [string, () => void][] = [
    ['the author typed', () => (text = 'Harbor and')],
    ['another slide was opened', () => store.dispatch(navigateSlide(1))],
    ['the course was read again', open],
    [
      'an action changed the files',
      () => store.dispatch(raiseCourseRevision()),
    ],
    [
      'the author changed a file of the project',
      () => store.dispatch(countFileChange()),
    ],
    [
      'a change of its file ended',
      () => store.dispatch(endFileChange(['notes.txt', 'alpha/lesson/one.md'])),
    ],
    [
      'a change of a folder above it ended',
      () => store.dispatch(endFileChange(['alpha'])),
    ],
    [
      'a change of a path that is not known ended',
      () => store.dispatch(endFileChange([''])),
    ],
  ];
  it.each(changes)('is refused after %s', async (_what, work) => {
    start();
    const { revision } = await read();
    await change(work);
    expect(await suggest('Bay', revision)).toMatchObject({
      ok: false,
      error: slideChangedMessage,
    });
    expect(card).toBeNull();
  });

  it('stays when a change of other files ends, before and after Apply', async () => {
    const endOthers = () =>
      store.dispatch(endFileChange(['notes.txt', 'alpha/lesson/two.md']));
    start();
    const { revision } = await read();
    await change(endOthers);
    expect(await suggest('Bay', revision)).toMatchObject({ ok: true });
    await change(endOthers);
    expect(card).toMatchObject({ state: 'waiting', canApply: true });

    await press('apply');
    await change(endOthers);
    expect(card).toMatchObject({ state: 'applied', canUndo: true });
    await press('undo');
    expect(text).toBe('Harbor');
  });

  it.each([
    ['no revision', () => undefined],
    ['a made-up revision', () => 'one'],
    ['an earlier revision', (earlier: unknown) => earlier],
  ])('is refused with %s', async (_what, revisionOf) => {
    start();
    const { revision } = await read();
    await read();
    expect(await suggest('Bay', revisionOf(revision))).toMatchObject({
      ok: false,
      error: expect.stringContaining('Read the slide first'),
    });
    expect(card).toBeNull();
  });

  it('is refused with the revision of the window before a restart', async () => {
    const { unmount } = start();
    const { revision } = await read();
    unmount();
    start();
    expect(await suggest('Bay', revision)).toMatchObject({ ok: false });
    expect(card).toBeNull();
  });

  it('uses its revision once, but not when the editor cannot show the text', async () => {
    start();
    const { revision } = await read();
    checkText.mockReturnValueOnce({ status: 'refused', reason: 'Not shown.' });
    expect(await suggest('Bay', revision)).toMatchObject({
      ok: false,
      error: 'Not shown.',
    });
    expect(await suggest('Bay', revision)).toMatchObject({ ok: true });
    expect(await suggest('Dune', revision)).toMatchObject({ ok: false });
    expect(card?.after).toBe('Bay');
  });

  it('opens no card for the same text or an empty one', async () => {
    start();
    expect(await readAndSuggest('Harbor')).toMatchObject({
      ok: true,
      status: 'unchanged',
    });
    expect(await readAndSuggest(' \n')).toMatchObject({ ok: false });
    expect(card).toBeNull();
  });

  it('is refused by a host that cannot show it', async () => {
    listener = undefined;
    start();
    expect(await readAndSuggest()).toMatchObject({
      ok: false,
      error: expect.stringContaining('cannot show'),
    });
  });

  it('takes the place of one that still waits, and says so', async () => {
    start();
    await readAndSuggest();
    const { id } = card ?? {};
    expect(await readAndSuggest('Dune')).toMatchObject({
      hasReplacedEarlier: true,
    });
    expect(card).toMatchObject({ after: 'Dune', state: 'waiting' });
    expect(card?.id).not.toBe(id);
  });

  it('goes away with the editor', async () => {
    const { unmount } = start();
    await readAndSuggest();
    unmount();
    expect(card).toBeNull();
  });
});

describe('the card of a suggested edit', () => {
  beforeEach(async () => {
    start();
    await readAndSuggest();
  });

  it('puts the text into the slide with Apply, and takes it back', async () => {
    await press('apply');
    expect(text).toBe('Bay');
    expect(card).toMatchObject({
      state: 'applied',
      isUnsaved: true,
      canUndo: true,
    });
    expect((await read()).lastSuggestion).toBe('applied');

    await press('undo');
    expect(text).toBe('Harbor');
    expect(card).toBeNull();
    expect((await read()).lastSuggestion).toBe('undone');
  });

  it('applies once when Apply is pressed twice', async () => {
    replaceText.mockImplementation(async (next: string) => {
      // The slide still has the earlier text when the second press arrives.
      await Promise.resolve();
      text = next;
      return { status: 'replaced', text: next };
    });
    await act(async () => {
      card?.apply();
      card?.apply();
    });
    expect(replaceText).toHaveBeenCalledTimes(1);
  });

  it('applies nothing when the slide changes between the press and the change', async () => {
    settle.mockImplementation(async () => {
      text = 'Harbor and more';
      return { status: 'settled' };
    });
    await press('apply');
    expect(replaceText).not.toHaveBeenCalled();
    expect(text).toBe('Harbor and more');
    expect(card?.state).toBe('stale');
  });

  it('tells within a second that the slide changed, and is usable again when it is as before', async () => {
    await change(() => (text = 'Harbor and'));
    expect(card?.state).toBe('stale');
    await press('apply');
    expect(replaceText).not.toHaveBeenCalled();
    expect((await read()).lastSuggestion).toBe('stale');

    await change(() => (text = 'Harbor'));
    expect(card?.state).toBe('waiting');
  });

  it('applies nothing to another slide with the same title and text', async () => {
    await change(() => store.dispatch(navigateSlide(1)));
    expect(card?.state).toBe('elsewhere');
    await press('apply');
    expect(replaceText).not.toHaveBeenCalled();

    await change(() => store.dispatch(navigateSlide(0)));
    expect(card?.state).toBe('waiting');
  });

  it('cannot be applied after the course was read again', async () => {
    await change(open);
    expect(card?.state).toBe('stale');
    await press('apply');
    expect(replaceText).not.toHaveBeenCalled();
  });

  it.each([
    ['is refused', { status: 'refused', reason: 'The project is closed.' }],
    ['fails', new Error('Failed at /home/author')],
  ])('stays and says why when Apply %s', async (_how, result) => {
    replaceText.mockImplementationOnce(async () => {
      if (result instanceof Error) throw result;
      return result;
    });
    await press('apply');
    expect(card).toMatchObject({
      state: 'waiting',
      problem: expect.stringMatching(/^[^/]+$/),
    });
    await press('apply');
    expect(card).toMatchObject({ state: 'applied', problem: undefined });
  });

  it('cannot be taken back for a text that is not the one of its slide', async () => {
    replaceText.mockImplementationOnce(async () => {
      // The author opens the other slide before the answer comes.
      store.dispatch(navigateSlide(1));
      text = 'Other slide';
      return { status: 'replaced', text };
    });
    await press('apply');
    expect(card).toMatchObject({ state: 'applied', canUndo: false });

    // The slide of the card never gets that text from the edit.
    await change(() => store.dispatch(navigateSlide(0)));
    expect(card).toMatchObject({ state: 'applied', canUndo: false });
    await press('undo');
    expect(replaceText).toHaveBeenCalledTimes(1);
  });

  it('cannot be taken back when the editor cannot read the earlier text', async () => {
    checkText.mockImplementation((next: string) =>
      next === 'Harbor'
        ? { status: 'refused', reason: 'The editor cannot show the new text.' }
        : { status: 'ready', text: next },
    );
    await press('apply');
    expect(card).toMatchObject({ state: 'applied', canUndo: false });
    await change(() => undefined);
    expect(card).toMatchObject({ state: 'applied', canUndo: false });
  });

  it('cannot be taken back when the author typed before the answer came', async () => {
    replaceText.mockImplementationOnce(async () => {
      text = 'Bay and more';
      return { status: 'replaced', text: 'Bay' };
    });
    await press('apply');
    expect(card).toMatchObject({ state: 'applied', canUndo: false });
    await change(() => undefined);
    expect(card?.canUndo).toBe(false);
  });

  it.each([
    ['typing', 'Bay and more'],
    ['an Undo that writes the earlier text in another way', 'Harbor\n'],
    ['a save that changed the text', '---\nid: 1\n---\nBay'],
  ])('cannot be taken back any more after %s', async (_what, newer) => {
    await press('apply');
    const early = card;
    await change(() => (text = newer));
    expect(card).toMatchObject({
      state: 'applied',
      canUndo: false,
      problem: expect.stringContaining('changed after you applied'),
    });
    await act(async () => early?.undo());
    expect(text).toBe(newer);

    // Redo could still bring the newer text back, and a new text would end that.
    await change(() => (text = 'Bay'));
    expect(card?.canUndo).toBe(false);
    await act(async () => early?.undo());
    expect(replaceText).toHaveBeenCalledTimes(1);
  });

  it('is not taken back over text of a field that the card did not see', async () => {
    await press('apply');
    settle.mockImplementation(async () => {
      text = 'Bay with a tip';
      return { status: 'settled' };
    });
    await press('undo');
    expect(text).toBe('Bay with a tip');
    expect(replaceText).toHaveBeenCalledTimes(1);
    expect(card).toMatchObject({
      canUndo: false,
      problem: expect.stringContaining('changed after you applied'),
    });
  });

  it('is taken back only in its own slide and course', async () => {
    await press('apply');
    // The other slide has the same title and now the same text.
    await change(() => store.dispatch(navigateSlide(1)));
    expect(card?.canUndo).toBe(false);
    await press('undo');
    expect(replaceText).toHaveBeenCalledTimes(1);

    await change(() => store.dispatch(navigateSlide(0)));
    expect(card).toMatchObject({ canUndo: true, problem: undefined });
    const early = card;
    await change(open);
    expect(card).toBeNull();
    await act(async () => early?.undo());
    expect(replaceText).toHaveBeenCalledTimes(1);
  });

  it('says why it cannot be taken back now, and can be a moment later', async () => {
    await press('apply');
    const reason = 'The project is closed.';
    settle.mockImplementationOnce(async () => ({ status: 'refused', reason }));
    await press('undo');
    expect(card).toMatchObject({ canUndo: true, problem: reason });
    replaceText.mockImplementationOnce(async () => ({
      status: 'refused',
      reason,
    }));
    await press('undo');
    expect(card).toMatchObject({ canUndo: true, problem: reason });
    expect(text).toBe('Bay');

    await press('undo');
    expect(text).toBe('Harbor');
    expect(card).toBeNull();
  });

  it('can be declined, and the assistant learns it', async () => {
    await press('close');
    expect(card).toBeNull();
    expect(text).toBe('Harbor');
    expect((await read()).lastSuggestion).toBe('declined');
  });

  it('does nothing for a button of an earlier edit', async () => {
    const earlier = card;
    await readAndSuggest('Dune');
    expect(card).toMatchObject({
      after: 'Dune',
      hasReplacedEarlier: true,
      canApply: false,
    });
    await act(async () => jest.advanceTimersByTime(1000));
    expect(card?.canApply).toBe(true);
    await act(async () => {
      earlier?.apply();
      earlier?.close();
    });
    expect(replaceText).not.toHaveBeenCalled();
    expect(card).toMatchObject({ after: 'Dune', state: 'waiting' });
  });

  it('can be applied a moment after it took the place of another one', async () => {
    await readAndSuggest('Dune');
    await act(async () => jest.advanceTimersByTime(900));
    await press('apply');
    expect(replaceText).not.toHaveBeenCalled();
    await act(async () => jest.advanceTimersByTime(100));
    await press('apply');
    expect(text).toBe('Dune');
  });

  it('waits for nothing once it is closed, replaced or gone', async () => {
    const waiting = jest.getTimerCount();
    await readAndSuggest('Dune');
    expect(jest.getTimerCount()).toBe(waiting + 1);
    await readAndSuggest('Lake');
    expect(jest.getTimerCount()).toBe(waiting + 1);
    await press('close');
    expect(jest.getTimerCount()).toBe(0);

    await readAndSuggest('Dune');
    await readAndSuggest('Lake');
    expect(jest.getTimerCount()).toBe(waiting + 1);
    cleanup();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('is for the slide that was read, not for a new one in its place', async () => {
    await change(() => store.dispatch(navigateSlide(1)));
    const { revision } = await read();
    await suggest('Dune', revision);
    const next = await read();
    const [slide] = course().blocks[0].aus[0].slides.slice(1);
    // Nothing looks at the slide between these two.
    await change(() => {
      store.dispatch(deleteSlide({ lessonIndex: 0, slideIndex: 1 }));
      store.dispatch(
        addASlide({ slide: slide as never, blockIndex: 0, auIndex: 0 }),
      );
    });
    expect(store.getState().courseBuilder.currentSlideIndex).toBe(1);
    expect(card?.state).toBe('stale');
    await press('apply');
    expect(replaceText).not.toHaveBeenCalled();
    expect((await suggest('Dune', next.revision)).error).toBe(
      slideChangedMessage,
    );
  });

  it('is saved once the course was saved, also when another edit follows', async () => {
    await press('apply');
    await change(() => undefined);
    // A save that fails leaves the course as unsaved as it was.
    expect(card?.isUnsaved).toBe(true);
    await change(() => {
      store.dispatch(updateDirtyDisplay({ counter: 0 }));
      store.dispatch(updateDirtyDisplay({ reason: 'edit' }));
    });
    expect(card).toMatchObject({ state: 'applied', isUnsaved: false });
  });

  it('shows the text as the editor writes it, and applies that', async () => {
    checkText.mockReturnValueOnce({ status: 'ready', text: '**Bay**' });
    await readAndSuggest('__Bay__');
    expect(card?.after).toBe('**Bay**');
    await act(async () => jest.advanceTimersByTime(1000));
    await press('apply');
    expect(replaceText).toHaveBeenCalledWith('**Bay**', false);
  });

  it('compares both texts in the spelling of the editor', async () => {
    const id = (end: number) =>
      `20270101-00000000-0000-4000-8000-00000000000${end}`;
    const picture = (end: number) => `<img id="${id(end)}" src="a.png" />`;
    text = `__Bay__ ![](a.png) ${picture(1)}`;
    spellText.mockReturnValueOnce(`**Bay** ${picture(2)} ${picture(1)}`);
    checkText.mockReturnValueOnce({
      status: 'ready',
      text: `**Port** ${picture(3)} ${picture(1)}`,
    });
    await readAndSuggest(`__Port__ ![](a.png) ${picture(1)}`);
    expect(card?.before).toBe(text);
    // The id of a picture that had none is a new one each time.
    expect(card?.compared).toEqual({
      before: `**Bay** <img src="a.png" /> ${picture(1)}`,
      after: `**Port** <img src="a.png" /> ${picture(1)}`,
    });
  });

  it('shows the text again when the editor would now write it differently', async () => {
    const earlier = card?.id;
    checkText.mockReturnValueOnce({ status: 'ready', text: '**Bay**' });
    await press('apply');
    expect(replaceText).not.toHaveBeenCalled();
    expect(card).toMatchObject({
      after: '**Bay**',
      canApply: false,
      problem: expect.stringContaining('another way'),
    });
    expect(card?.id).not.toBe(earlier);
  });

  const animated = (keyLine: string, delay = 0) =>
    `---\nanimations:\n  - id: entry\n    ${keyLine}\n    directiveId: anim_a\n    delay: ${delay}\n---\n\nBay`;
  const example = (key: number) =>
    `${animated('targetNodeKey: "42"')}\n\n    targetNodeKey: ${key}\n`;
  it.each([
    ['the key of an animation', animated('targetNodeKey: "6"'), undefined],
    [
      'the comment at a key',
      animated('targetNodeKey: "6" # the pier'),
      expect.stringContaining('another way'),
    ],
    [
      'another line of an animation',
      animated('targetNodeKey: "6"', 1),
      expect.stringContaining('another way'),
    ],
    [
      'a line like a key in the body',
      example(6),
      expect.stringContaining('another way'),
      example(5),
    ],
  ])(
    'tells after Apply whether the slide got another text, for %s',
    async (
      _what,
      written,
      problem,
      suggested = animated('targetNodeKey: "42"'),
    ) => {
      await readAndSuggest(suggested);
      await act(async () => jest.advanceTimersByTime(1000));
      replaceText.mockImplementationOnce(async () => {
        text = written;
        return { status: 'replaced', text };
      });
      await press('apply');
      expect(card).toMatchObject({ state: 'applied', canUndo: true });
      expect(card?.problem).toEqual(problem);

      await press('undo');
      expect(text).toBe('Harbor');
    },
  );

  it('stays and says so when Apply changes nothing', async () => {
    replaceText.mockImplementationOnce(async () => ({
      status: 'replaced',
      text,
    }));
    await press('apply');
    expect(card).toMatchObject({
      state: 'waiting',
      problem: expect.stringContaining('Nothing changed'),
    });
    expect((await read()).lastSuggestion).toBe('waiting');
  });

  it('gives the stored text back, and says so when it cannot', async () => {
    await press('apply');
    replaceText.mockImplementationOnce(async () => {
      text = 'Harbor, in another spelling';
      return { status: 'replaced', text };
    });
    await press('undo');
    expect(replaceText).toHaveBeenLastCalledWith('Harbor', true);
    expect(card).toMatchObject({
      state: 'applied',
      canUndo: false,
      problem: expect.stringContaining('another way'),
    });
    expect((await read()).lastSuggestion).toBe('applied');
  });
});
