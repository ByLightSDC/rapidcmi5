import { renderHook } from '@testing-library/react';
import { usePublishActions } from './usePublishActions';
import { GitFS } from '../../../../services/storage/fileSystem';
import { fsType } from '../../../../redux/repoManagerReducer';

const mockProcessAu = jest.fn();

jest.mock('react-redux', () => ({
  useSelector: () => ({
    currentBranch: 'main',
    fileState: { selectedCourse: { basePath: 'course' } },
  }),
}));
jest.mock('@rapid-cmi5/ui', () => ({
  config: {},
  debugLog: jest.fn(),
  useRangeApi: () => ({ isRangeEnabled: true, processAu: mockProcessAu }),
}));
// The real context module loads the whole editor, and the hook only needs this helper.
jest.mock('./GitContext', () => ({
  getRepoAccess: (repoAccessObject: unknown) => repoAccessObject,
}));

const repo = { repoName: 'project', fileSystemType: fsType.localFileSystem };
const courseYaml = `
courseId: https://example.com/course
courseTitle: Course
blocks:
  - blockName: Block
    aus:
      - auName: Unit
        slides: []
`;
const cmi5Build = jest.fn();

const exportCourse = () => {
  const fs = new GitFS(true);
  jest.spyOn(fs, 'getFolderStructure').mockResolvedValue([
    {
      id: 'course/RC5.yaml',
      name: 'RC5.yaml',
      isBranch: false,
      content: courseYaml,
    },
  ]);
  const { result } = renderHook(() => usePublishActions(fs, repo));
  return result.current.handleDownloadCmi5Zip({ zipName: 'package' });
};

describe('exporting a package from the desktop app', () => {
  const originalIpc = window.ipc;

  beforeEach(() => {
    jest.clearAllMocks();
    window.ipc = { cmi5Build, testInPlayer: jest.fn() };
  });

  afterAll(() => {
    window.ipc = originalIpc;
  });

  it('creates no mappings when the save dialog is cancelled', async () => {
    cmi5Build.mockResolvedValue({ success: false, canceled: true });

    await expect(exportCourse()).resolves.toBe('canceled');

    expect(cmi5Build).toHaveBeenCalledTimes(1);
    expect(mockProcessAu).not.toHaveBeenCalled();
  });

  it('reports a failed build and creates no mappings', async () => {
    cmi5Build.mockResolvedValue({ success: false, canceled: false });

    await expect(exportCourse()).rejects.toThrow(
      'The package could not be built',
    );

    expect(cmi5Build).toHaveBeenCalledTimes(1);
    expect(mockProcessAu).not.toHaveBeenCalled();
  });

  it('reports a package that could not be written and creates no mappings', async () => {
    cmi5Build.mockRejectedValue(new Error('The disk is full'));

    await expect(exportCourse()).rejects.toThrow('The disk is full');

    expect(mockProcessAu).not.toHaveBeenCalled();
  });

  it('creates one mapping per unit after the package is saved', async () => {
    cmi5Build.mockResolvedValue({
      success: true,
      canceled: false,
      filePath: '/downloads/package.zip',
    });

    await expect(exportCourse()).resolves.toBe('completed');

    expect(cmi5Build).toHaveBeenCalledTimes(1);
    expect(mockProcessAu).toHaveBeenCalledTimes(1);
    expect(mockProcessAu).toHaveBeenCalledWith(
      expect.objectContaining({ auName: 'Unit' }),
      'https://example.com/course/block',
    );
  });
});
