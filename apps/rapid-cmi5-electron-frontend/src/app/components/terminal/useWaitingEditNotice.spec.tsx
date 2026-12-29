import { NotificationsProvider, useNotifications } from '@toolpad/core';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { useWaitingEditNotice } from './useWaitingEditNotice';

function Subject({ waitingId }: { waitingId?: string }) {
  useWaitingEditNotice(waitingId);
  return null;
}
const page = (waitingId?: string) => (
  <NotificationsProvider>
    <Subject waitingId={waitingId} />
  </NotificationsProvider>
);
const notice = () => screen.queryByRole('alert')?.textContent;

it('names an edit that waits until it is looked at or settled', async () => {
  const { rerender } = render(page());
  expect(notice()).toBeUndefined();

  rerender(page('one'));
  expect(notice()).toBe(
    'The assistant suggested an edit. Open AI Tools to review it.',
  );

  // Another edit took the place of the first one, and there is one notice.
  rerender(page('two'));
  await waitFor(() => expect(screen.getAllByRole('alert')).toHaveLength(1));

  rerender(page());
  await waitFor(() => expect(notice()).toBeUndefined());
});

it('makes room for a later error, but not while the author is away', () => {
  jest.useFakeTimers();
  const failed = 'The course was not saved.';
  function Failing() {
    const { show } = useNotifications();
    return <button onClick={() => show(failed)}>Save</button>;
  }
  render(
    <NotificationsProvider>
      <Subject waitingId="one" />
      <Failing />
    </NotificationsProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save' }));

  fireEvent.blur(window);
  act(() => jest.advanceTimersByTime(60_000));
  expect(notice()).toContain('The assistant suggested an edit.');

  fireEvent.focus(window);
  act(() => jest.advanceTimersByTime(10_000));
  expect(notice()).toBe(failed);
  jest.useRealTimers();
});
