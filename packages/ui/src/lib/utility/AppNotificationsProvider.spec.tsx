import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { useState } from 'react';
import ModalDialog from '../modals/ModalDialog';
import { lightTheme } from '../styles/muiTheme';
import { AppNotificationsProvider } from './AppNotificationsProvider';
import { useToaster } from './useToaster';

function Page() {
  const displayToaster = useToaster();
  const [open, setOpen] = useState(true);

  return (
    <>
      <p>Page behind the dialog</p>
      {open && (
        <ModalDialog
          title="Settings"
          buttons={['Close', 'Apply']}
          dialogProps={{ open: true }}
          handleAction={(index) => {
            if (index === 0) {
              setOpen(false);
              return;
            }
            displayToaster({ message: 'First failure', severity: 'error' });
            displayToaster({ message: 'Second failure', severity: 'error' });
          }}
        />
      )}
    </>
  );
}

// The role queries skip everything under aria-hidden, as a screen reader does.
describe('notifications raised while a dialog is open', () => {
  beforeEach(() => {
    render(
      <ThemeProvider theme={lightTheme}>
        <AppNotificationsProvider>
          <Page />
        </AppNotificationsProvider>
      </ThemeProvider>,
    );
  });

  it('places messages at the bottom right and leaves the close action available', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    const alert = await screen.findByRole('alert');
    expect(alert.closest('.MuiSnackbar-root')).toHaveClass(
      'MuiSnackbar-anchorOriginBottomRight',
    );
    expect(within(alert).getByRole('button', { name: 'Close' })).toBeEnabled();
  });

  it('are exposed by their role while the page stays hidden', async () => {
    const apply = screen.getByRole('button', { name: 'Apply' });
    act(() => apply.focus());
    fireEvent.click(apply);

    expect(await screen.findByRole('alert')).toHaveTextContent('First failure');
    expect(
      screen.getByText('Page behind the dialog').closest('[aria-hidden=true]'),
    ).not.toBeNull();
    expect(apply).toHaveFocus();
  });

  it('are exposed one after another when several are waiting', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('First failure');
    expect(screen.queryByText('Second failure')).not.toBeInTheDocument();
    expect(screen.getByText('2')).not.toBeVisible();
    fireEvent.click(within(alert).getByRole('button', { name: 'Close' }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent('Second failure'),
    );
  });

  it('stay on screen after the dialog closes', async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
    const alert = await screen.findByRole('alert');
    const dialog = within(screen.getByRole('dialog'));
    fireEvent.click(dialog.getByRole('button', { name: 'Close' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(alert).toBeVisible();
  });
});
