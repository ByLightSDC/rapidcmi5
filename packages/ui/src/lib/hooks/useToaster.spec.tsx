import '@testing-library/jest-dom';
import { fireEvent, render, waitFor } from '@testing-library/react';
import { NotificationsProvider } from '@toolpad/core';
import { useToaster } from '../utility/useToaster';

const message = 'Quiz passed — Don’t Panic, you scored 92%';

function ShowMessage({
  severity,
}: {
  severity: 'success' | 'info' | 'warning' | 'error';
}) {
  const show = useToaster();
  return <button onClick={() => show({ message, severity })}>Show</button>;
}

it.each(['success', 'info', 'warning', 'error'] as const)(
  'shows the message with %s severity and closes it on request',
  async (severity) => {
    const { getByRole, findByRole, queryByRole } = render(
      <NotificationsProvider>
        <ShowMessage severity={severity} />
      </NotificationsProvider>,
    );
    fireEvent.click(getByRole('button', { name: 'Show' }));
    const alert = await findByRole('alert');
    expect(alert).toHaveTextContent(message);
    expect(alert).toHaveClass(
      `MuiAlert-color${severity[0].toUpperCase()}${severity.slice(1)}`,
    );
    fireEvent.click(getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(queryByRole('alert')).toBeNull());
  },
);
