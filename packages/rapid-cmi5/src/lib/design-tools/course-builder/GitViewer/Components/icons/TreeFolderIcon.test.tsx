import { fireEvent, render, waitFor } from '@testing-library/react';
import { TreeFolderIcon } from './TreeFolderIcon';

const mockToast = jest.fn();
const mockCreate = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({ useToaster: () => mockToast }));
jest.mock('../../hooks/useContextMenu', () => ({ useContextMenu: () => ({}) }));
jest.mock('../../hooks/usePopup', () => ({
  usePopup: () => ({
    handleNewFile: mockCreate,
    handleNewDir: mockCreate,
  }),
}));
jest.mock('../../modals/FileContextMenu', () => () => null);
jest.mock('../../modals/PopupInput', () => () => null);
jest.mock('../../../../rapidcmi5_mdx/styles/styles', () => ({}));

it('names a dropped file that cannot be written', async () => {
  mockCreate.mockRejectedValue(new Error('Disk full'));
  const { getByText } = render(
    <TreeFolderIcon
      isOpen
      element={{ id: 'folder', name: 'folder', parent: null, children: [] }}
      currentRepo="repo"
    />,
  );
  const file = new File(['data'], 'example');
  file.arrayBuffer = async () => new ArrayBuffer(4);
  fireEvent.drop(getByText('folder'), { dataTransfer: { files: [file] } });

  await waitFor(() =>
    expect(mockToast).toHaveBeenCalledWith({
      severity: 'error',
      message: expect.stringContaining('example'),
    }),
  );
  expect(mockCreate).toHaveBeenCalledTimes(1);
});
