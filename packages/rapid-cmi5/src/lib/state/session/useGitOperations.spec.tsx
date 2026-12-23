import { act, renderHook } from '@testing-library/react';
import JSZip from 'jszip';
import { useGitOperations } from './useGitOperations';
import { repoNameInUseMessage } from '../../services/course/messages';
import { GitFS } from '../../services/storage/fileSystem';
import { fsType } from '../store/repoManagerReducer';
import { ImportRepoZipType } from '../dialogs/CourseBuilderApiTypes';

const mockDispatch = jest.fn();
const mockGitOperator = {
  clearCache: jest.fn(),
  listRepos: jest.fn(),
  listRepoRemotes: jest.fn(),
  setGitConfig: jest.fn(),
};

jest.mock('react-redux', () => ({
  useDispatch: () => mockDispatch,
  useSelector: () => ({
    currentBranch: 'main',
    fileSystemType: 'localFileSystem',
  }),
}));
jest.mock('../../services/git/gitOperations', () => ({
  GitOperations: jest.fn().mockImplementation(() => mockGitOperator),
}));

const createZipFile = async () => {
  const zip = new JSZip();
  zip.file('README.md', 'Imported');
  const content = await zip.generateAsync({ type: 'arraybuffer' });
  // The jsdom File has no arrayBuffer method, so only that method is provided.
  return { arrayBuffer: async () => content } as unknown as File;
};

const createRequest = async (
  repoDirName: string,
): Promise<ImportRepoZipType> => ({
  repoDirName,
  authorName: 'Author',
  authorEmail: 'author@example.com',
  zipFile: await createZipFile(),
});

describe('importing a repository zip', () => {
  const fs = {
    importGitRepoZip: jest.fn(),
    deleteRepo: jest.fn(),
    savesTogether: () => false,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockGitOperator.listRepos.mockResolvedValue(['course']);
    mockGitOperator.listRepoRemotes.mockResolvedValue([]);
    mockGitOperator.setGitConfig.mockResolvedValue(undefined);
  });

  it('rejects a name in use and leaves the existing repository untouched', async () => {
    const { result } = renderHook(() =>
      useGitOperations(fs as unknown as GitFS, null),
    );
    const request = await createRequest('Course');

    let error: unknown;
    await act(async () => {
      error = await result.current
        .handleImportRepoZip(request)
        .catch((reason: unknown) => reason);
    });

    expect(error).toEqual(Error(repoNameInUseMessage));
    expect(mockGitOperator.listRepos).toHaveBeenCalledWith(
      fsType.localFileSystem,
    );
    expect(fs.importGitRepoZip).not.toHaveBeenCalled();
    expect(fs.deleteRepo).not.toHaveBeenCalled();
    expect(mockDispatch).not.toHaveBeenCalled();
  });

  it('imports under a free name', async () => {
    const { result } = renderHook(() =>
      useGitOperations(fs as unknown as GitFS, null),
    );
    const request = await createRequest('New Course');

    await act(async () => {
      await result.current.handleImportRepoZip(request);
    });

    expect(fs.importGitRepoZip).toHaveBeenCalledTimes(1);
    expect(fs.importGitRepoZip).toHaveBeenCalledWith(expect.any(JSZip), {
      repoName: 'new-course',
      fileSystemType: fsType.localFileSystem,
    });
    expect(fs.deleteRepo).not.toHaveBeenCalled();
  });
});
