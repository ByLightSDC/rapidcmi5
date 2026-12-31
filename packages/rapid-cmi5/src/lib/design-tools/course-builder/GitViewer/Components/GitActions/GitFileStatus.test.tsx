import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { GitOperations } from '../../../../../services/git/gitOperations';
import { createNewFsInstance } from '../../../../../services/storage/gitFsInstance';
import { fsType } from '../../../../../services/storage/repository';
import { StorageNotOwnedError } from '../../../../../services/storage/writerLock';
import GitFileStatus from './GitFileStatus';

const mockToaster = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ModalDialog:
    jest.requireActual<typeof import('@rapid-cmi5/ui')>('@rapid-cmi5/ui')
      .ModalDialog,
  projectFiles: {},
  EditorIcon: () => null,
  useToaster: () => mockToaster,
}));

it.each(['modified', 'staged'] as const)(
  'keeps the reported status when a bulk operation fails for a %s file',
  async (status) => {
    mockToaster.mockClear();
    const stage = jest.fn().mockRejectedValue(new Error('Stage failed'));
    const unstage = jest.fn().mockRejectedValue(new Error('Unstage failed'));
    render(
      <GitFileStatus
        modifiedFiles={[{ name: 'lesson.md', status }]}
        gettingRepoStatus={false}
        handleStageAll={stage}
        handleUnstageAll={unstage}
      />,
    );

    const checkbox = screen.getByRole('checkbox') as HTMLInputElement;
    const staged = status === 'staged';
    expect(checkbox.checked).toBe(staged);
    fireEvent.click(checkbox);
    expect(staged ? unstage : stage).toHaveBeenCalledTimes(1);
    await waitFor(() =>
      expect(mockToaster).toHaveBeenCalledWith(
        expect.objectContaining({ severity: 'error' }),
      ),
    );
    expect(checkbox.checked).toBe(staged);
  },
);

it.each(['modified', 'staged'] as const)(
  'names the file when a single %s file cannot be updated',
  async (status) => {
    mockToaster.mockClear();
    const update = jest.fn().mockRejectedValue(new Error('Access denied'));
    render(
      <GitFileStatus
        modifiedFiles={[{ name: 'lesson/slide.md', status }]}
        gettingRepoStatus={false}
        handeleStageFile={update}
        handeleUnStageFile={update}
      />,
    );

    fireEvent.click(screen.getByRole('checkbox'));
    expect(update).toHaveBeenCalledWith('lesson/slide.md');
    await waitFor(() =>
      expect(mockToaster).toHaveBeenCalledWith({
        message: expect.stringContaining('lesson/slide.md'),
        severity: 'error',
      }),
    );
  },
);

it('shows why a file was not staged when the reason is for the author', async () => {
  const stage = jest.fn().mockRejectedValue(new StorageNotOwnedError());
  render(
    <GitFileStatus
      modifiedFiles={[{ name: 'notes.txt', status: 'modified' }]}
      gettingRepoStatus={false}
      handeleStageFile={stage}
      handeleUnStageFile={stage}
    />,
  );
  fireEvent.click(screen.getByRole('checkbox'));

  await waitFor(() =>
    expect(mockToaster).toHaveBeenCalledWith({
      message: expect.stringContaining('nothing was saved'),
      severity: 'error',
    }),
  );
});

// These are the rows of the files that stop a commit until they are staged.
it.each([
  'deleted_unstaged',
  'staged_with_changes',
  'added_with_changes',
] as const)('stages the file when a %s row is ticked', (status) => {
  const stage = jest.fn().mockResolvedValue(undefined);
  const unstage = jest.fn().mockResolvedValue(undefined);
  render(
    <GitFileStatus
      modifiedFiles={[{ name: 'notes.txt', status }]}
      gettingRepoStatus={false}
      handeleStageFile={stage}
      handeleUnStageFile={unstage}
    />,
  );

  fireEvent.click(screen.getByRole('checkbox'));

  expect(stage).toHaveBeenCalledWith('notes.txt');
  expect(unstage).not.toHaveBeenCalled();
});

it('turns off the actions of a list that is out of date until it is read again', async () => {
  const update = jest.fn().mockResolvedValue(undefined);
  const readStatus = jest.fn().mockResolvedValue(undefined);
  render(
    <GitFileStatus
      modifiedFiles={[{ name: 'lesson.md', status: 'staged' }]}
      gettingRepoStatus={false}
      isStatusStale
      handleReadStatus={readStatus}
      handleStageAll={update}
      handleUnstageAll={update}
      handeleStageFile={update}
      handeleUnStageFile={update}
      handleRevertFile={update}
      handleRemoveFile={update}
    />,
  );

  for (const checkbox of screen.getAllByRole('checkbox')) {
    expect((checkbox as HTMLInputElement).disabled).toBe(true);
  }
  expect(
    screen.getByRole<HTMLButtonElement>('button', { name: 'Discard changes' })
      .disabled,
  ).toBe(true);
  screen.getByText(/could not be read/i);

  fireEvent.click(screen.getByRole('button', { name: 'Read Status Again' }));
  expect(readStatus).toHaveBeenCalledTimes(1);
});

it('offers only the tick for a new file that was staged and then deleted', async () => {
  const stage = jest.fn().mockResolvedValue(undefined);
  render(
    <GitFileStatus
      modifiedFiles={[{ name: 'lesson/new.md', status: 'added_then_deleted' }]}
      gettingRepoStatus={false}
      handeleStageFile={stage}
      handeleUnStageFile={jest.fn()}
      handleRemoveFile={jest.fn()}
      handleRevertFile={jest.fn()}
    />,
  );

  expect(screen.getByText('Added Then Deleted')).toBeTruthy();
  expect(screen.queryByRole('button')).toBeNull();
  const checkbox = screen.getByRole<HTMLInputElement>('checkbox');
  expect(checkbox.checked).toBe(false);
  fireEvent.click(checkbox);
  await waitFor(() => expect(stage).toHaveBeenCalledWith('lesson/new.md'));
});

it('shows on desktop what a stopped branch switch left staged, with a tick', async () => {
  // The desktop app reports these rows after it stopped a switch by Git.
  Object.defineProperty(window, 'fsApi', {
    configurable: true,
    value: {
      getStatus: async () => [
        ['added.md', 0, 2, 2],
        ['changed.md', 1, 2, 2],
        ['edited.md', 1, 2, 1],
        ['removed.md', 1, 0, 0],
        ['slide.md', 1, 1, 1],
        ['untracked.md', 0, 2, 0],
      ],
    },
  });
  const desktop = createNewFsInstance(false);
  desktop.isElectron = true;
  const modifiedFiles = await new GitOperations(desktop)
    .gitRepoStatus({
      repoName: 'project',
      fileSystemType: fsType.localFileSystem,
    })
    .finally(() => Reflect.deleteProperty(window, 'fsApi'));
  const stage = jest.fn();
  render(
    <GitFileStatus
      modifiedFiles={modifiedFiles}
      gettingRepoStatus={false}
      handeleStageFile={stage}
      handeleUnStageFile={stage}
    />,
  );

  const [, ...rows] = screen.getAllByRole('row');
  expect(
    rows.map((row) => {
      const [, file, status] = within(row).getAllByRole('cell');
      const { checked } = within(row).getByRole<HTMLInputElement>('checkbox');
      return [file.textContent, status.textContent, checked];
    }),
  ).toEqual([
    ['added.md', 'Added', true],
    ['changed.md', 'Staged', true],
    ['edited.md', 'Modified', false],
    ['removed.md', 'Deleted', true],
    ['untracked.md', 'Untracked', false],
  ]);
});

it('distinguishes unread changes from a clean project', () => {
  render(
    <GitFileStatus
      modifiedFiles={[]}
      gettingRepoStatus={false}
      isStatusStale
    />,
  );
  expect(screen.queryByText('No changes found')).toBeNull();
  expect(screen.getByText(/couldn't check for changes/i)).toBeTruthy();
});

it.each([
  ['modified', 'Discard changes'],
  ['untracked', 'Delete file'],
  ['added', 'Delete file'],
] as const)(
  'asks before discarding files with status %s',
  async (status, action) => {
    const name = 'lesson/notes.md';
    const files = new Map([[name, 'Edited']]);
    render(
      <GitFileStatus
        modifiedFiles={[{ name, status }]}
        gettingRepoStatus={false}
        handleRevertFile={async (path) => {
          files.set(path, 'Original');
        }}
        handleRemoveFile={(path) => files.delete(path)}
      />,
    );
    const ask = () =>
      fireEvent.click(screen.getByRole('button', { name: action }));
    ask();
    expect(files.get(name)).toBe('Edited');
    const dialog = screen.getByRole('dialog');
    expect(dialog.textContent).toContain(name);
    expect(dialog.textContent).toContain('cannot be undone');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(files.get(name)).toBe('Edited');
    ask();
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: action }),
    );
    await waitFor(() =>
      expect(
        screen.getByRole<HTMLButtonElement>('button', { name: action })
          .disabled,
      ).toBe(false),
    );
    expect(files.get(name)).toBe(
      action === 'Delete file' ? undefined : 'Original',
    );
  },
);

it('keeps a second click from acting on the next file', async () => {
  const first = { name: 'one/notes.md', status: 'untracked' } as const;
  const second = { name: 'two/notes.md', status: 'untracked' } as const;
  let finish: () => void = () => undefined;
  const pending = new Promise<void>((resolve) => {
    finish = resolve;
  });
  const remove = jest.fn(() => pending);
  const list = (files: (typeof first | typeof second)[]) => (
    <GitFileStatus
      modifiedFiles={files}
      gettingRepoStatus={false}
      handleRevertFile={jest.fn()}
      handleRemoveFile={remove}
    />
  );
  const { rerender } = render(list([first, second]));
  const actions = () =>
    screen.getAllByRole<HTMLButtonElement>('button', { name: 'Delete file' });
  fireEvent.click(actions()[0]);
  expect(screen.getByRole('dialog').textContent).toContain(first.name);
  fireEvent.click(
    within(screen.getByRole('dialog')).getByRole('button', {
      name: 'Delete file',
    }),
  );
  rerender(list([second]));
  expect(actions()[0].disabled).toBe(true);
  finish();
  await waitFor(() => expect(actions()[0].disabled).toBe(false));
  fireEvent.click(actions()[0], { detail: 2 });
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(remove.mock.calls).toHaveLength(1);
});

it('explains why a new file with further edits has nothing to restore', () => {
  const stage = jest.fn().mockResolvedValue(undefined);
  render(
    <GitFileStatus
      modifiedFiles={[
        { name: 'course/RC5.yaml', status: 'added_with_changes' },
      ]}
      gettingRepoStatus={false}
      handeleStageFile={stage}
      handeleUnStageFile={jest.fn()}
      handleRemoveFile={jest.fn()}
      handleRevertFile={jest.fn()}
    />,
  );
  screen.getByText('No committed version to restore.');
  expect(screen.queryByRole('button')).toBeNull();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(stage).toHaveBeenCalledWith('course/RC5.yaml');
});

it('closes a discard question when status is read again with the same files', () => {
  const files = [{ name: 'lesson/notes.md', status: 'modified' as const }];
  const revert = jest.fn();
  const list = (reading: boolean) => (
    <GitFileStatus
      modifiedFiles={files}
      gettingRepoStatus={reading}
      handleRevertFile={revert}
      handleRemoveFile={jest.fn()}
    />
  );
  const { rerender } = render(list(false));
  fireEvent.click(screen.getByRole('button', { name: 'Discard changes' }));
  screen.getByRole('dialog');
  rerender(list(true));
  expect(screen.queryByRole('dialog')).toBeNull();
  rerender(list(false));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(revert).not.toHaveBeenCalled();
});
