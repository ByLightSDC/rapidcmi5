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
