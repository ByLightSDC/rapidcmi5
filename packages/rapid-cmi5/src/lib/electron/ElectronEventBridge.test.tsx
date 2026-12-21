import { render } from '@testing-library/react';
import { AuthorError } from '../design-tools/course-builder/GitViewer/utils/authorError';
import { ElectronEventsBridge } from './ElectronEventBridge';

const mockWrite = jest.fn();
const mockHasEditorCrashed = jest.fn();
jest.mock('react-redux', () => ({ useSelector: () => ({}) }));
jest.mock('../redux/courseBuilderReducer', () => ({}));
jest.mock('../redux/repoManagerReducer', () => ({ fsType: {} }));
jest.mock(
  '../design-tools/course-builder/GitViewer/session/GitContext',
  () => ({
    GitContext: jest.requireActual('react').createContext({}),
  }),
);
jest.mock('../design-tools/rapidcmi5_mdx/contexts/RC5Context', () => ({
  RC5Context: jest.requireActual('react').createContext({
    saveCourseFile: () => mockWrite(),
    getMarkdownData: () => mockWrite(),
    hasEditorCrashed: () => mockHasEditorCrashed(),
  }),
}));
jest.mock(
  '../design-tools/course-builder/GitViewer/utils/gitFsInstance',
  () => ({
    getFsInstance: jest.fn(),
  }),
);
jest.mock(
  '../design-tools/course-builder/GitViewer/session/useCourseOperations',
  () => ({
    useCourseOperations: () => ({
      assertCourseCanBeReplaced: () => undefined,
    }),
  }),
);
jest.mock(
  '../design-tools/course-builder/GitViewer/utils/useCourseOperationsUtils',
  () => ({
    createNewCourseFS: () => mockWrite(),
  }),
);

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
