import { render } from '@testing-library/react';
import { AuthorError } from '../services/course/authorError';
import { slideChangedMessage } from '../services/course/messages';
import { ElectronEventsBridge } from './ElectronEventBridge';

const mockWrite = jest.fn();
const mockHasEditorCrashed = jest.fn();
const mockSaveSlide = jest.fn();
const mockToast = jest.fn();
const mockFieldMessage = jest.fn();
const mockEditor = { revision: 0, slide: 'one.md' };
jest.mock('react-redux', () => ({
  useSelector: () => ({}),
  useStore: () => ({ getState: () => ({}) }),
}));
jest.mock('../state/store/courseBuilderReducer', () => ({
  courseRevision: () => mockEditor.revision,
  currentCourse: () => 'course',
  openSlidePath: () => mockEditor.slide,
}));
jest.mock('@rapid-cmi5/ui', () => ({ useToaster: () => mockToast }));
jest.mock('../state/store/repoManagerReducer', () => ({ fsType: {} }));
jest.mock('../state/session/GitContext', () => ({
  GitContext: jest.requireActual('react').createContext({}),
}));
jest.mock('../state/course/RC5Context', () => ({
  RC5Context: jest.requireActual('react').createContext({
    saveCourseFile: () => mockWrite(),
    getMarkdownData: () => mockWrite(),
    saveMarkdownToCurrentSlide: (text: string) => mockSaveSlide(text),
    hasEditorCrashed: () => mockHasEditorCrashed(),
    getUnsavedFieldMessage: () => mockFieldMessage(),
  }),
}));
jest.mock('../services/storage/gitFsInstance', () => ({
  getFsInstance: jest.fn(),
}));
jest.mock('../state/session/useCourseOperations', () => ({
  useCourseOperations: () => ({
    assertCourseCanBeReplaced: () => undefined,
    loadCourse: async () => undefined,
  }),
}));
jest.mock('../services/course/useCourseOperationsUtils', () => ({
  createNewCourseFS: () => mockWrite(),
  slugifyPath: (title: string) => title,
}));

const originalEvents = window.electronEvents;
afterEach(() => {
  window.electronEvents = originalEvents;
  jest.restoreAllMocks();
});

it.each([
  'course:saveCourse',
  'course:createCourse',
  'slide:readCurrent',
  'slide:updateCurrent',
])('keeps %s error details local', async (channel) => {
  const send = jest.fn();
  const on = jest.fn();
  window.electronEvents = { send, on };
  const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const error = new Error('Failed at /home/author/course or C:\\Users\\author');
  mockWrite.mockImplementation(() => {
    throw error;
  });
  render(<ElectronEventsBridge />);
  const handler = on.mock.calls.find(([name]) => name === channel)?.[1];

  await handler({ requestId: 'id', markdown: 'text' });

  expect(send).toHaveBeenCalledWith(channel + ':done', {
    requestId: 'id',
    ok: false,
    error: expect.stringMatching(/^[^/\\]+$/),
  });
  expect(log).toHaveBeenCalledWith(expect.any(String), error);
});

it.each([
  ['The field "Title" is not saved.', 1],
  [undefined, 0],
])(
  'tells the author after a save by a desktop client: %s',
  async (fieldMessage, count) => {
    const send = jest.fn();
    const on = jest.fn();
    window.electronEvents = { send, on };
    mockToast.mockClear();
    mockFieldMessage.mockReturnValue(fieldMessage);
    mockWrite.mockReturnValue(['one.md']);
    render(<ElectronEventsBridge />);

    await on.mock.calls.find(([name]) => name === 'course:saveCourse')?.[1]({
      requestId: 'id',
    });

    expect(send).toHaveBeenCalledWith('course:saveCourse:done', {
      requestId: 'id',
      ok: true,
      changedFiles: ['one.md'],
    });
    expect(mockToast).toHaveBeenCalledTimes(count);
    if (count) {
      expect(mockToast).toHaveBeenCalledWith({
        message: `Files Saved Locally. ${fieldMessage}`,
        severity: 'warning',
      });
    }
  },
);

it('creates no course for a desktop client while a field has text that is not saved', async () => {
  const send = jest.fn();
  const on = jest.fn();
  window.electronEvents = { send, on };
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  mockWrite.mockClear();
  mockFieldMessage.mockReturnValue('The field "Title" is not saved.');
  render(<ElectronEventsBridge />);

  await on.mock.calls.find(([name]) => name === 'course:createCourse')?.[1]({
    requestId: 'id',
  });
  mockFieldMessage.mockReset();

  expect(mockWrite).not.toHaveBeenCalled();
  expect(send).toHaveBeenCalledWith('course:createCourse:done', {
    requestId: 'id',
    ok: false,
    error: expect.stringContaining('The field "Title" is not saved.'),
  });
});

it.each(['course:saveCourse', 'course:createCourse', 'slide:updateCurrent'])(
  'tells a desktop client why %s was refused',
  async (channel) => {
    const send = jest.fn();
    const on = jest.fn();
    window.electronEvents = { send, on };
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockWrite.mockImplementation(() => {
      throw new AuthorError('The course is already being saved.');
    });
    render(<ElectronEventsBridge />);

    await on.mock.calls.find(([name]) => name === channel)?.[1]({
      requestId: 'id',
      markdown: 'text',
    });

    expect(send).toHaveBeenCalledWith(`${channel}:done`, {
      requestId: 'id',
      ok: false,
      error: 'The course is already being saved.',
    });
  },
);

it.each([
  ['slide:readCurrent', true, 'The slide editor has crashed.'],
  ['slide:updateCurrent', true, 'The slide editor has crashed.'],
  ['slide:readCurrent', false, 'No slide is currently active'],
  ['slide:updateCurrent', false, 'No slide is currently active'],
])(
  'tells a desktop client why %s has no slide when crashed is %s',
  async (channel, hasCrashed, reason) => {
    const send = jest.fn();
    const on = jest.fn();
    window.electronEvents = { send, on };
    mockWrite.mockReturnValue(undefined);
    mockHasEditorCrashed.mockReturnValue(hasCrashed);
    render(<ElectronEventsBridge />);

    await on.mock.calls.find(([name]) => name === channel)?.[1]({
      requestId: 'id',
      markdown: 'text',
    });

    expect(send).toHaveBeenCalledWith(`${channel}:done`, {
      requestId: 'id',
      ok: false,
      error: expect.stringContaining(reason),
    });
  },
);

it('tells a desktop client the id that its new course got', async () => {
  const send = jest.fn();
  const on = jest.fn();
  window.electronEvents = { send, on };
  mockWrite.mockReturnValue('https://example.com/field/own');
  render(<ElectronEventsBridge />);

  await on.mock.calls.find(([name]) => name === 'course:createCourse')?.[1]({
    requestId: 'id',
    course: { courseTitle: 'field', courseId: 'https://example.com/field' },
  });

  expect(send).toHaveBeenCalledWith('course:createCourse:done', {
    requestId: 'id',
    ok: true,
    courseId: 'https://example.com/field/own',
  });
});

describe('an update of the slide that a desktop client has read', () => {
  let send: jest.Mock;
  let ask: (channel: string, markdown?: string) => Promise<void>;

  beforeEach(async () => {
    send = jest.fn();
    const on = jest.fn();
    window.electronEvents = { send, on };
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockSaveSlide.mockReset().mockReturnValue(true);
    mockWrite.mockReturnValue('text');
    render(<ElectronEventsBridge />);
    ask = (channel, markdown) =>
      on.mock.calls.find(([name]) => name === channel)?.[1]({
        requestId: 'id',
        markdown,
      });
    await ask('slide:readCurrent');
  });

  it.each([
    ['its files were changed', () => (mockEditor.revision += 1)],
    ['another slide was opened', () => (mockEditor.slide = 'two.md')],
  ])('is refused after %s, until it is read again', async (_what, change) => {
    change();
    await ask('slide:updateCurrent', 'answer');

    expect(send).toHaveBeenLastCalledWith('slide:updateCurrent:done', {
      requestId: 'id',
      ok: false,
      error: slideChangedMessage,
    });
    expect(mockSaveSlide).not.toHaveBeenCalled();

    await ask('slide:readCurrent');
    await ask('slide:updateCurrent', 'answer');
    expect(mockSaveSlide).toHaveBeenCalledWith('answer');
  });

  it('is stored while nothing has changed', async () => {
    await ask('slide:updateCurrent', 'answer');
    expect(mockSaveSlide).toHaveBeenCalledWith('answer');
  });
});
