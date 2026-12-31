import { act, renderHook, waitFor } from '@testing-library/react';
import { useGitRepoStatus } from './useGitRepoStatus';
import { GitFS } from '../../services/storage/fileSystem';
import { GitOperations } from '../../services/git/gitOperations';
import { fsType } from '../store/repoManagerReducer';
import { assertNoOpenReview } from '../../services/course/exclusiveSave';

jest.mock('react-redux', () => ({
  useSelector: () => ({ currentBranch: 'main' }),
}));
jest.mock('../../services/git/gitOperations', () => ({
  GitOperations: jest.fn().mockImplementation(() => mockGitOperator),
}));

const mockGitOperator = {
  clearCache: jest.fn(),
  gitResolveFile: jest.fn(),
  gitRepoStatus: jest.fn(),
  gitGetUntrackedAndDeletedFiles: jest.fn(),
  gitRemoveAllModified: jest.fn().mockResolvedValue([]),
  gitFacts: jest.fn(),
  gitCommits: jest.fn(),
  readPullReview: jest.fn().mockResolvedValue({ status: 'none' }),
  gitListStash: jest.fn().mockResolvedValue([]),
  getStashStatus: jest.fn().mockResolvedValue(undefined),
};
const repo = { repoName: 'course', fileSystemType: fsType.localFileSystem };
const projectWithHead = {
  fs: {
    promises: { stat: jest.fn().mockResolvedValue({ isFile: () => true }) },
  },
} as unknown as GitFS;
const person = {
  name: 'Author',
  email: 'author@example.com',
  timestamp: 0,
  timezoneOffset: 0,
};
/** Stash actions need a commit to go back to. */
const firstCommit = {
  oid: 'first',
  payload: '',
  commit: {
    message: 'First',
    tree: 'tree',
    parent: [],
    author: person,
    committer: person,
  },
};

describe('staging status updates', () => {
  beforeEach(() => jest.clearAllMocks());

  it('reuses the operator across renders and clears its cache on a repository change', () => {
    const fs = {} as GitFS;
    const { result, rerender } = renderHook(
      (currentRepo) => useGitRepoStatus(currentRepo, false, fs),
      { initialProps: repo },
    );
    const resolve = result.current.resolveGitRepoStatus;
    mockGitOperator.clearCache.mockClear();
    rerender(repo);
    expect(result.current.resolveGitRepoStatus).toBe(resolve);
    expect(mockGitOperator.clearCache).not.toHaveBeenCalled();

    rerender({ ...repo, repoName: 'other' });
    expect(mockGitOperator.clearCache).toHaveBeenCalledTimes(1);
    expect(GitOperations).toHaveBeenCalledTimes(1);
  });

  it('reuses bulk staging results without scanning files or reloading history', async () => {
    const fs = { getFolderStructureWithMtime: jest.fn() } as unknown as GitFS;
    const { result } = renderHook(() => useGitRepoStatus(repo, false, fs));
    await act(async () => {
      await result.current.resolveFile(
        repo,
        ['lesson.md', 'other.md'],
        [
          { name: 'lesson.md', status: 'untracked' },
          { name: 'other.md', status: 'modified' },
        ],
      );
    });
    await act(async () => {
      await result.current.resolveFile(
        repo,
        ['lesson.md'],
        [{ name: 'lesson.md', status: 'staged' }],
      );
    });
    expect(result.current.modifiedFiles).toEqual([
      { name: 'other.md', status: 'modified' },
      { name: 'lesson.md', status: 'staged' },
    ]);
    expect(result.current.numStaged).toBe(1);
    expect(result.current.canCommit).toBe(true);
    expect(GitOperations).toHaveBeenCalledTimes(1);
    expect(fs.getFolderStructureWithMtime).not.toHaveBeenCalled();
    expect(mockGitOperator.gitRepoStatus).not.toHaveBeenCalled();
    expect(mockGitOperator.gitCommits).not.toHaveBeenCalled();
    expect(mockGitOperator.gitResolveFile).not.toHaveBeenCalled();
  });

  it('checks only the selected file and refreshes stash actions once', async () => {
    mockGitOperator.gitResolveFile.mockResolvedValue({
      name: 'lesson.md',
      status: 'staged',
    });
    const { result } = renderHook(() =>
      useGitRepoStatus(repo, true, projectWithHead),
    );
    await act(async () => result.current.setGitRepoCommits([firstCommit]));
    mockGitOperator.gitListStash.mockClear();
    mockGitOperator.getStashStatus.mockClear();
    await act(async () => {
      await result.current.resolveFile(repo, 'lesson.md');
    });
    expect(mockGitOperator.gitResolveFile).toHaveBeenCalledWith(
      repo,
      'lesson.md',
    );
    expect(mockGitOperator.gitListStash).toHaveBeenCalledTimes(1);
    expect(mockGitOperator.getStashStatus).toHaveBeenCalledTimes(1);
    expect(mockGitOperator.gitRepoStatus).not.toHaveBeenCalled();
    expect(result.current.numStaged).toBe(1);
  });

  it('waits for the remote lookup before reporting completion', async () => {
    let finish!: () => void;
    const lookup = new Promise<void>((resolve) => {
      finish = resolve;
    });
    mockGitOperator.gitFacts.mockReturnValueOnce(
      lookup.then(() => ({
        remote: { kind: 'known', value: false, at: 1 },
        committed: { kind: 'known', value: null, at: 1 },
        unpushed: { kind: 'known', value: 0, at: 1 },
      })),
    );
    const { result } = renderHook(() =>
      useGitRepoStatus(repo, false, {} as GitFS),
    );
    const done = jest.fn();
    await act(async () => {
      const pending = result.current.resolvePushStatus(repo).then(done);
      await Promise.resolve();
      expect(done).not.toHaveBeenCalled();
      finish();
      await pending;
    });
    expect(done).toHaveBeenCalledTimes(1);
    expect(result.current.isRepoConnectedToRemote).toBe(false);
  });

  it('disables stash actions when the stash lookup fails', async () => {
    mockGitOperator.gitListStash.mockResolvedValueOnce(['saved']);
    const { result } = renderHook(() =>
      useGitRepoStatus(repo, true, projectWithHead),
    );
    await act(async () => result.current.setGitRepoCommits([firstCommit]));
    await waitFor(() => expect(result.current.canPop).toBe(true));

    mockGitOperator.gitListStash.mockRejectedValueOnce(
      new Error('Unavailable'),
    );
    await act(async () => {
      await result.current.resolveFile(repo, 'lesson.md', [
        { name: 'lesson.md', status: 'modified' },
      ]);
    });
    expect(result.current.canPop).toBe(false);
    expect(result.current.canStash).toBe(false);
  });

  it.each([
    ['succeeds', async () => []],
    ['fails', () => Promise.reject(new Error('Busy'))],
  ])(
    'reads once more for the calls that come during a read that %s',
    async (_name, end) => {
      let endFirst: () => void = () => undefined;
      const held = new Promise<void>((resolve) => {
        endFirst = resolve;
      });
      mockGitOperator.gitCommits.mockResolvedValue([]);
      mockGitOperator.gitRepoStatus
        .mockImplementationOnce(() => held.then(end))
        .mockResolvedValueOnce([{ name: 'late.md', status: '*modified' }]);
      const { result } = renderHook(() =>
        useGitRepoStatus(repo, false, { isElectron: true } as GitFS),
      );
      const read = () => result.current.resolveGitRepoStatus(repo);

      await act(async () => {
        const first = read().catch(() => undefined);
        // Both calls come after a change that the first read may have missed.
        const later = [read(), read()];
        endFirst();
        await Promise.all([first, ...later]);
      });

      expect(mockGitOperator.gitRepoStatus).toHaveBeenCalledTimes(2);
      expect(result.current.modifiedFiles).toEqual([
        { name: 'late.md', status: '*modified' },
      ]);
      expect(result.current.isStatusStale).toBe(false);
      expect(result.current.gettingRepoStatus).toBe(false);
    },
  );

  it('removes files no longer changed without dropping unrelated changes', async () => {
    const { result } = renderHook(() =>
      useGitRepoStatus(repo, false, {} as GitFS),
    );
    await act(async () => {
      await result.current.resolveFile(
        repo,
        ['deleted.md', 'other.md'],
        [
          { name: 'deleted.md', status: 'added_then_deleted' },
          { name: 'other.md', status: 'modified' },
        ],
      );
    });
    await act(async () => {
      await result.current.resolveFile(repo, ['deleted.md'], []);
    });
    expect(result.current.modifiedFiles).toEqual([
      { name: 'other.md', status: 'modified' },
    ]);
    expect(result.current.canCommit).toBe(false);
  });

  it('shows tracked browser edits older than the last commit', async () => {
    const fs = {
      isElectron: false,
      getFolderStructureWithMtime: jest
        .fn()
        .mockResolvedValue([
          { id: 'old.md', name: 'old.md', isBranch: false, mtime: 1000 },
        ]),
      getFileContent: jest.fn().mockResolvedValue(null),
    } as unknown as GitFS;
    mockGitOperator.gitGetUntrackedAndDeletedFiles.mockResolvedValue({
      untracked: [],
      deleted: [],
      needsUnstage: [],
    });
    mockGitOperator.gitCommits.mockResolvedValue([]);
    mockGitOperator.gitRepoStatus.mockImplementation(
      async (_repo, paths: string[]) =>
        paths.includes('old.md')
          ? [{ name: 'old.md', status: 'modified' }]
          : [],
    );

    const { result } = renderHook(() => useGitRepoStatus(repo, false, fs));
    await act(async () => {
      await result.current.resolveGitRepoStatus(repo);
    });

    expect(result.current.modifiedFiles).toEqual([
      { name: 'old.md', status: 'modified' },
    ]);
    expect(result.current.canStage).toBe(true);
  });

  it('holds saves back while a review of the open project waits', async () => {
    const fs = {} as GitFS;
    const { result } = renderHook(() => useGitRepoStatus(repo, false, fs));
    mockGitOperator.gitCommits.mockResolvedValue([]);
    mockGitOperator.gitRepoStatus.mockResolvedValue([]);
    mockGitOperator.readPullReview.mockResolvedValueOnce({
      status: 'unreadable',
      reason: 'note',
    });
    await act(async () => {
      await result.current.resolveGitRepoStatus(repo).catch(() => undefined);
    });
    expect(result.current.pullReview.status).toBe('unreadable');
    expect(assertNoOpenReview).toThrow('A pull is waiting');

    await act(() => result.current.resetRepoStatus());
    expect(result.current.pullReview.status).toBe('none');
    expect(assertNoOpenReview).not.toThrow();
  });
});
