import { act, renderHook } from '@testing-library/react';
import { AuthorError } from '../../../../services/course/authorError';
import { useContextMenu } from './useContextMenu';
import { GitContext } from '../../../../state/session/GitContext';

const mockToast = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToast,
}));
const mockAsk = jest.fn(async () => true);
jest.mock('../../../../app/leaveStep', () => ({
  useFileStep: () => mockAsk,
}));
jest.mock('react-redux', () => ({
  ...jest.requireActual('react-redux'),
  useDispatch: () => jest.fn(),
  useSelector: (select: (state: unknown) => unknown) =>
    select({
      courseBuilder: { expandedFileTreeNodes: {}, repoFolderChange: false },
      repoManager: { fileState: { clipBoard: 'notes.txt' } },
    }),
}));

const folder = {
  id: 'media',
  name: 'media',
  parent: null,
  children: [],
  isBranch: true,
};

afterEach(() => jest.restoreAllMocks());

it.each([
  ['onRename', 'Renaming "media"'],
  ['onDelete', 'Deleting "media"'],
  ['onPaste', 'Pasting "notes.txt" into "media"'],
] as const)('reports a failure of %s', async (action, text) => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const fail = jest.fn().mockRejectedValue(new Error('Disk full'));
  const { result } = renderHook(useContextMenu, {
    wrapper: ({ children }) => (
      <GitContext.Provider
        value={
          {
            currentRepo: 'repo',
            assertCanMoveFile: async () => undefined,
            handleRenameFile: fail,
            handleDeleteFile: fail,
            handleCopyFile: fail,
          } as never
        }
      >
        {children}
      </GitContext.Provider>
    ),
  });

  await act(() =>
    action === 'onRename'
      ? result.current.onRename('assets', folder)
      : result.current[action](folder),
  );

  expect(fail).toHaveBeenCalledTimes(1);
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({
      severity: 'error',
      message: expect.stringContaining(text),
    }),
  );
});

it.each(['onRename', 'onDelete'] as const)(
  'refuses %s before it asks about unsaved text',
  async (action) => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    mockAsk.mockClear();
    const change = jest.fn();
    const { result } = renderHook(useContextMenu, {
      wrapper: ({ children }) => (
        <GitContext.Provider
          value={
            {
              currentRepo: 'repo',
              assertCanMoveFile: async () => {
                throw new AuthorError('A course names it.');
              },
              handleRenameFile: change,
              handleDeleteFile: change,
            } as never
          }
        >
          {children}
        </GitContext.Provider>
      ),
    });

    await act(() =>
      action === 'onRename'
        ? result.current.onRename('assets', folder)
        : result.current.onDelete(folder),
    );

    expect(mockAsk).not.toHaveBeenCalled();
    expect(change).not.toHaveBeenCalled();
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'A course names it.' }),
    );
  },
);
