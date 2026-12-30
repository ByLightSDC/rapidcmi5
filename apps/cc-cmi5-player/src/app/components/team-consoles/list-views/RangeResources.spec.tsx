import { render, screen, within } from '@testing-library/react';
import type { DeployedAutoGrader } from '@rapid-cmi5/range-data-access';
import RangeResources from './RangeResources';

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('../../testSupport/controls').controls,
  LoadingUi: ({ message }: { message: string }) => <span>{message}</span>,
}));

it('shows ordered team tasks and the supplied progress in the exercise', () => {
  const graders = [
    { uuid: 'b', autograder: { name: 'Verify' }, result: { success: false } },
    { uuid: 'a', autograder: { name: 'Read' }, result: { success: true } },
  ] as DeployedAutoGrader[];
  const { rerender } = render(
    <RangeResources isLoaded={false} graders={[]} progress={0} />,
  );
  expect(screen.getByText('Loading Autograders')).toBeTruthy();
  rerender(<RangeResources isLoaded graders={[]} progress={-1} />);
  expect(screen.getByText('No Autograders found')).toBeTruthy();
  rerender(<RangeResources isLoaded graders={graders} progress={50} />);
  expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe(
    '50',
  );
  expect(screen.getByText('1 of 2 complete')).toBeTruthy();
  const [first, second] = screen.getAllByRole('listitem');
  expect(within(first).getByText('Read')).toBeTruthy();
  expect(within(first).getByText('Completed')).toBeTruthy();
  expect(within(second).getByText('Pending')).toBeTruthy();
});
