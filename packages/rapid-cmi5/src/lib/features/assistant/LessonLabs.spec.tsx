import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LessonLabs } from './LessonLabs';

const mockSearch = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useRangeClient: () => ({ enabled: true }),
  useRangeApi: () => ({ searchScenarios: mockSearch }),
}));

it('offers a place for an empty result and keeps only the lab name and local ID', async () => {
  const user = userEvent.setup();
  const onResults = jest.fn();
  const onChoose = jest.fn();
  const props = { onResults, onChoose, onSettings: jest.fn() };
  mockSearch.mockReturnValue({ data: { status: 200, body: {} } });
  const { rerender } = render(<LessonLabs {...props} words="coast" />);
  expect(screen.getByText(/No matching labs/)).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Leave a place for the lab' }),
  ).toBeVisible();

  mockSearch.mockReturnValue({ error: new Error('Unavailable') });
  rerender(<LessonLabs {...props} words="river" />);
  expect(
    screen.getByText(/Check the lab service address in Integrations/),
  ).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Open Integrations' }),
  ).toBeVisible();

  const lab = { name: 'Map scale', uuid: 'lab-id' };
  const data = [
    { ...lab, description: 'Internal note', other: 'Not for the chat' },
  ];
  mockSearch.mockReturnValue({ data: { status: 200, body: { data } } });
  rerender(<LessonLabs {...props} words="map" />);
  expect(mockSearch).toHaveBeenLastCalledWith('map', 10, 0);
  expect(onResults).toHaveBeenLastCalledWith([lab]);
  expect(document.body).not.toHaveTextContent(
    /lab-id|Internal note|Not for the chat/,
  );
  await user.click(screen.getByRole('button', { name: lab.name }));
  expect(onChoose).toHaveBeenCalledWith(lab.name, lab);
});
