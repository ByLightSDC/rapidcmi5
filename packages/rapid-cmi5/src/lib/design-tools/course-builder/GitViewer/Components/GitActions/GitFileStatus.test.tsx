import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import GitFileStatus from './GitFileStatus';

const mockToaster = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({ useToaster: () => mockToaster }));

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
    (screen.getByRole('button', { name: /revert/i }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  screen.getByText(/could not be read/i);

  fireEvent.click(screen.getByRole('button', { name: 'Read Status Again' }));
  expect(readStatus).toHaveBeenCalledTimes(1);
});
