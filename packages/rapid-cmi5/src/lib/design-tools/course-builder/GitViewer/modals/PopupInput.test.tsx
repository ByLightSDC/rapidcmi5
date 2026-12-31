import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import PopupInput from './PopupInput';

const mockToaster = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  projectFiles: {},
  ButtonInfoField: () => null,
  useToaster: () => mockToaster,
  ButtonModalMainUi: 'button',
  ButtonModalCancelUi: 'button',
  FileUpload: ({
    onFolderSelected,
  }: {
    onFolderSelected: (files: File[], selected: boolean) => void;
  }) => (
    <button
      onClick={() => {
        const file = new File(['a'], 'lesson.md');
        Object.defineProperty(file, 'webkitRelativePath', {
          value: 'course/lesson.md',
        });
        file.arrayBuffer = async () => new Uint8Array([97]).buffer;
        onFolderSelected([file], true);
      }}
    >
      Import
    </button>
  ),
}));

it.each(['file', 'dir'] as const)(
  'closes the %s popup on Escape without saving',
  (type) => {
    const close = jest.fn();
    const create = jest.fn();
    render(
      <PopupInput
        type={type}
        anchorEl={document.body}
        onClose={close}
        onCreateFile={create}
        onCreateFolder={create}
      />,
    );
    const input = screen.getByRole('textbox');
    fireEvent.keyDown(input, { key: 'Escape' });
    expect(close).toHaveBeenCalledTimes(1);
    expect(create).not.toHaveBeenCalled();
    expect(input.getAttribute('placeholder')).toBe(
      type === 'dir' ? 'Folder name' : 'File name',
    );
  },
);

function importFolder(createFolder: () => Promise<string>) {
  const createFile = jest.fn().mockResolvedValue(undefined);
  const close = jest.fn();
  render(
    <PopupInput
      anchorEl={document.body}
      type="dir"
      onClose={close}
      onCreateFile={createFile}
      onCreateFolder={createFolder}
    />,
  );
  fireEvent.click(screen.getByText('Import'));
  fireEvent.click(screen.getByText('Save'));
  return { createFile, close };
}

it('writes files into the actual folder after creation completes', async () => {
  let finish!: (name: string) => void;
  const folder = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const { createFile, close } = importFolder(() => folder);
  expect(createFile).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  finish('course-1');
  await waitFor(() => expect(close).toHaveBeenCalledTimes(1));
  expect(createFile).toHaveBeenCalledWith(
    'course-1/lesson.md',
    new Uint8Array([97]),
  );
});

it('keeps the popup open and skips writes if folder creation fails', async () => {
  const { createFile, close } = importFolder(
    jest.fn().mockRejectedValue(new Error('Failed')),
  );
  await waitFor(() =>
    expect(mockToaster).toHaveBeenCalledWith(
      expect.objectContaining({ severity: 'error' }),
    ),
  );
  expect(createFile).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
});
