import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { TreeFileIcon } from './TreeFileIcon';
import { GitContext } from '../../../../../state/session/GitContext';

const mockToast = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToast,
}));
jest.mock('react-redux', () => ({
  ...jest.requireActual('react-redux'),
  useDispatch: () => jest.fn(),
  useSelector: (select: (state: unknown) => unknown) =>
    select({
      courseBuilder: { expandedFileTreeNodes: {}, repoFolderChange: false },
      repoManager: { fileState: { clipBoard: null } },
    }),
}));

const file = { id: 'spare.txt', name: 'spare.txt', parent: null, children: [] };

function deleteFromMenu(handleDeleteFile: () => Promise<void>) {
  render(
    <GitContext.Provider
      value={
        {
          currentRepo: 'repo',
          assertCanMoveFile: async () => undefined,
          handleDeleteFile,
        } as never
      }
    >
      <TreeFileIcon element={file} />
    </GitContext.Provider>,
  );
  fireEvent.contextMenu(screen.getByText('spare.txt'));
  fireEvent.click(screen.getByTestId('DeleteIcon'));
  fireEvent.click(screen.getByTestId('CheckIcon'));
}

const expectClosedMenu = () =>
  waitFor(() => expect(screen.queryByRole('menu')).toBeNull());

afterEach(() => jest.restoreAllMocks());

it('closes the menu after a successful delete', async () => {
  const remove = jest.fn().mockResolvedValue(undefined);
  deleteFromMenu(remove);

  await expectClosedMenu();
  expect(remove).toHaveBeenCalledTimes(1);
});

it('closes the menu after a refused delete and asks again the next time', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const refuse = jest.fn().mockRejectedValue(new Error('Disk full'));
  deleteFromMenu(refuse);

  await expectClosedMenu();
  expect(mockToast).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining('Deleting "spare.txt"'),
    }),
  );

  fireEvent.contextMenu(screen.getByText('spare.txt'));
  expect(screen.queryByText('Delete "spare.txt"?')).toBeNull();
  expect(refuse).toHaveBeenCalledTimes(1);
});
