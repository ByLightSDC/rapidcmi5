import { renderHook } from '@testing-library/react';
import {
  CurrentLessonAssetsContextProvider,
  findAvailableAssetName,
  useLessonAssets,
} from './LessonAssetsContext';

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
  mockFiles.clear();
  jest.clearAllMocks();
});

jest.mock('@rapid-cmi5/ui', () => ({ debugLogError: jest.fn() }));
jest.mock('react-redux', () => ({
  useSelector: (selector: () => unknown) => selector(),
}));
jest.mock('../redux/courseBuilderReducer', () => ({
  currentAuPath: () => 'lesson',
  currentSlideNum: () => 1,
}));
jest.mock('../redux/repoManagerReducer', () => ({
  currentRepoAccessObjectSel: () => ({
    fileSystemType: 'local',
    repoName: 'course',
  }),
}));
jest.mock(
  '../design-tools/course-builder/GitViewer/utils/gitFsInstance',
  () => ({
    getFsInstance: () => ({
      fs: { promises: { stat: mockStat } },
      createFile: mockWrite,
    }),
  }),
);
jest.mock('../design-tools/course-builder/GitViewer/session/GitContext', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return {
    GitContext: createContext({
      handleStageFile: (path: string) => mockStageFile(path),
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
