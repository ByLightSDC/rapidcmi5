import { renderHook, waitFor } from '@testing-library/react';
import { runPull } from '../../services/course/exclusiveSave';
import {
  lessonOutsideCourseMessage,
  pullRunningMessage,
} from '../../services/course/messages';
import {
  CurrentLessonAssetsContextProvider,
  findAvailableAssetName,
  useLessonAssets,
} from './LessonAssetsContext';

const mockOpen: { course?: string; lesson: string } = { lesson: '' };
const mockFiles = new Map<string, Uint8Array>();
const mockStageFile = jest.fn();
const mockStat = jest.fn(async (path: string) => {
  if (mockFiles.has(path.replace('/local/course/', ''))) return {};
  throw Object.assign(new Error('Missing file'), { code: 'ENOENT' });
});
const mockWrite = jest.fn(
  async (_repo: unknown, path: string, data: Uint8Array) =>
    mockFiles.set(path, data),
);

beforeEach(() => {
  Object.assign(mockOpen, { course: 'lesson', lesson: 'lesson' });
  mockFiles.clear();
  jest.clearAllMocks();
});

jest.mock('@rapid-cmi5/ui', () => ({
  debugLogError: jest.fn(),
  useToaster: () => jest.fn(),
}));
jest.mock('react-redux', () => ({
  useSelector: (selector: () => unknown) => selector(),
}));
jest.mock('../store/courseBuilderReducer', () => ({
  currentAuPath: () => mockOpen.lesson,
  currentSlideNum: () => 1,
}));
jest.mock('../store/repoManagerReducer', () => ({
  currentRepoAccessObjectSel: () => ({
    fileSystemType: 'local',
    repoName: 'course',
  }),
  selectedCoursePathSel: () => mockOpen.course,
}));
jest.mock('../../services/storage/gitFsInstance', () => ({
  getFsInstance: () => ({
    fs: { promises: { stat: mockStat } },
    createFile: mockWrite,
  }),
}));
jest.mock('../session/GitContext', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return {
    GitContext: createContext({
      handleStageFile: (path: string) => mockStageFile(path),
      readFileStatus: async () => 'unknown',
    }),
  };
});

describe('findAvailableAssetName', () => {
  it.each<[string, string[], string]>([
    ['guide.pdf', [], 'guide.pdf'],
    ['guide.pdf', ['guide.pdf'], 'guide-1.pdf'],
    ['guide.pdf', ['guide.pdf', 'guide-1.pdf'], 'guide-2.pdf'],
    ['guide', ['guide'], 'guide-1'],
    ['guide.en.pdf', ['guide.en.pdf'], 'guide.en-1.pdf'],
  ])(
    'chooses %s with %j taken and returns %s',
    async (name, taken, expected) => {
      const exists = async (candidate: string) => taken.includes(candidate);
      await expect(findAvailableAssetName(name, exists)).resolves.toBe(
        expected,
      );
    },
  );
});

function renderAssets() {
  return renderHook(useLessonAssets, {
    wrapper: ({ children }) => (
      <CurrentLessonAssetsContextProvider>
        <div>{children}</div>
      </CurrentLessonAssetsContextProvider>
    ),
  });
}

it.each(['lookup', 'write'])(
  'rejects a failed %s and stages only the next upload',
  async (step) => {
    const { result } = renderAssets();
    const error = new Error('Access denied');
    if (step === 'lookup') mockStat.mockRejectedValueOnce(error);
    else mockWrite.mockRejectedValueOnce(error);

    const bytes = new Uint8Array([2]);
    const failed = result.current.uploadAsset('image', 'bad.png', bytes);
    const next = result.current.uploadAsset('image', 'good.png', bytes);

    await expect(failed).rejects.toBe(error);
    await expect(next).resolves.toBe('./Assets/Images/good.png');
    expect([...mockFiles]).toEqual([['lesson/Assets/Images/good.png', bytes]]);
    expect(mockStageFile.mock.calls).toEqual([
      ['lesson/Assets/Images/good.png'],
    ]);
  },
);

it('saves concurrent uploads separately and stages the paths it returns', async () => {
  const { result } = renderAssets();
  const first = new Uint8Array([1]);
  const second = new Uint8Array([2]);

  const paths = await Promise.all([
    result.current.uploadAsset('image', 'image.png', first),
    result.current.uploadAsset('image', 'image.png', second),
  ]);

  expect(paths).toEqual([
    './Assets/Images/image.png',
    './Assets/Images/image-1.png',
  ]);
  expect(mockFiles.get('lesson/Assets/Images/image.png')).toEqual(first);
  expect(mockFiles.get('lesson/Assets/Images/image-1.png')).toEqual(second);
  expect(mockStageFile).toHaveBeenCalledWith(
    'lesson/Assets/Images/image-1.png',
  );
});

it('refuses an upload during a pull and stores nothing', async () => {
  const { result } = renderAssets();
  const bytes = new Uint8Array([1]);

  await runPull(async () => {
    await expect(
      result.current.uploadAsset('image', 'late.png', bytes),
    ).rejects.toThrow(pullRunningMessage);
  });

  expect(mockFiles.size).toBe(0);
  expect(mockStageFile).not.toHaveBeenCalled();
});

it('stages a running upload before a pull starts', async () => {
  const { result } = renderAssets();
  const bytes = new Uint8Array([1]);
  const upload = result.current.uploadAsset('image', 'early.png', bytes);

  const staged = await runPull(async () => mockStageFile.mock.calls.length);

  expect(staged).toBe(1);
  await upload;
});

describe('the folder that an added file goes to', () => {
  const bytes = new Uint8Array([1]);
  const upload = (name = 'photo.png') =>
    renderAssets().result.current.uploadAsset('image', name, bytes);

  it.each([
    ['a nested folder of the course', 'alpha', 'alpha/part/intro'],
    ['the course folder', 'alpha', 'alpha'],
    ['a course that fills the project', '.', 'intro'],
    ['a path with a dot', 'alpha', './alpha/intro'],
    ['a path with an empty part', 'alpha', 'alpha//intro'],
    ['a path that turns back in the course', 'alpha', 'alpha/x/../intro'],
  ])('accepts %s', async (_what, course, lesson) => {
    Object.assign(mockOpen, { course, lesson });
    await expect(upload()).resolves.toBe('./Assets/Images/photo.png');
    expect(mockFiles.size).toBe(1);
  });

  it.each(['my photo.png', 'a..b.png', 'été.png', 'a\\b.png', '..png'])(
    'accepts the file name %s',
    async (name) => {
      Object.assign(mockOpen, { course: 'alpha', lesson: 'alpha/intro' });
      await expect(upload(name)).resolves.toBe(`./Assets/Images/${name}`);
      expect([...mockFiles.keys()]).toEqual([
        `alpha/intro/Assets/Images/${name}`,
      ]);
    },
  );

  it.each([['alpha\\..\\..\\other'], ['alphabet/intro'], ['old-name/intro']])(
    'is always in the course, case %#',
    async (lesson) => {
      Object.assign(mockOpen, { course: 'alpha', lesson });
      await expect(upload()).rejects.toThrow(
        lessonOutsideCourseMessage(lesson),
      );
      expect(mockStat).not.toHaveBeenCalled();
      expect(mockFiles.size).toBe(0);
      expect(mockStageFile).not.toHaveBeenCalled();
    },
  );

  it('keeps the next free name in the course too', async () => {
    Object.assign(mockOpen, { course: 'alpha', lesson: 'alpha/intro' });
    const name = '..\\..\\..\\..\\beta\\..\\alpha\\photo';
    await upload(name);
    await expect(upload(name)).rejects.toThrow(
      lessonOutsideCourseMessage('alpha/intro'),
    );
    expect([...mockFiles.keys()]).toEqual([
      `alpha/intro/Assets/Images/${name}`,
    ]);
  });

  it('follows the new name of the course once its lessons are read again', async () => {
    Object.assign(mockOpen, { course: 'renamed', lesson: 'alpha/intro' });
    const { result, rerender } = renderAssets();
    await expect(
      result.current.uploadAsset('image', 'photo.png', bytes),
    ).rejects.toThrow(lessonOutsideCourseMessage('alpha/intro'));

    mockOpen.lesson = 'renamed/intro';
    rerender();
    await result.current.uploadAsset('image', 'photo.png', bytes);
    expect([...mockFiles.keys()]).toEqual([
      'renamed/intro/Assets/Images/photo.png',
    ]);
  });

  it('needs a selected course', async () => {
    Object.assign(mockOpen, { course: undefined, lesson: 'alpha/intro' });
    await expect(upload()).rejects.toThrow('No selected course');
    expect(mockFiles.size).toBe(0);
  });

  it('stays in the first course when another one is opened meanwhile', async () => {
    Object.assign(mockOpen, { course: 'alpha', lesson: 'alpha/intro' });
    const { result, rerender } = renderAssets();
    let finish: () => void = () => undefined;
    mockStat.mockImplementationOnce(async () => {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      throw Object.assign(new Error('Missing file'), { code: 'ENOENT' });
    });
    const running = result.current.uploadAsset('image', 'photo.png', bytes);
    const waiting = result.current.uploadAsset('image', 'logo.png', bytes);
    await waitFor(() => expect(mockStat).toHaveBeenCalled());

    Object.assign(mockOpen, { course: 'beta', lesson: 'beta/intro' });
    rerender();
    finish();
    await Promise.all([running, waiting]);
    expect([...mockFiles.keys()]).toEqual([
      'alpha/intro/Assets/Images/photo.png',
      'alpha/intro/Assets/Images/logo.png',
    ]);
  });
});
