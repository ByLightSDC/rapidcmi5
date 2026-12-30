import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { ModalDialog } from './ModalDialog';

function Question() {
  const [result, setResult] = useState('');
  return result ? (
    <output>{result}</output>
  ) : (
    <ModalDialog
      title="New project"
      dialogProps={{ open: true }}
      buttons={['Cancel', 'Create project']}
      onDismiss={() => setResult('Closed without creating')}
      handleAction={(index) => setResult(index === 0 ? 'Canceled' : 'Created')}
    />
  );
}

test.each([
  ['Close', 'Closed without creating'],
  ['Cancel', 'Canceled'],
  ['Create project', 'Created'],
])('the %s action routes to its own handler', async (name, result) => {
  const user = userEvent.setup();
  render(<Question />);
  expect(screen.getByRole('dialog', { name: 'New project' })).toBeVisible();
  await user.click(screen.getByRole('button', { name }));
  expect(screen.getByRole('status')).toHaveTextContent(result);
});

test('Escape dismisses the window without choosing an action', async () => {
  const user = userEvent.setup();
  render(<Question />);
  await user.keyboard('{Escape}');
  expect(screen.getByRole('status')).toHaveTextContent(
    'Closed without creating',
  );
});

test('Escape uses Cancel only while it is available', async () => {
  const user = userEvent.setup();
  function Prompt({ busy }: { busy: boolean }) {
    const [choice, setChoice] = useState('');
    const buttons = ['Discard', 'Cancel', 'Save'];
    return choice ? (
      <output>{choice}</output>
    ) : (
      <ModalDialog
        title="Save changes?"
        buttons={buttons}
        disableButtons={busy}
        dialogProps={{ open: true }}
        handleAction={(index) => setChoice(buttons[index])}
      />
    );
  }
  const { rerender } = render(<Prompt busy />);
  await user.keyboard('{Escape}');
  expect(screen.getByRole('dialog')).toBeVisible();
  rerender(<Prompt busy={false} />);
  await user.keyboard('{Escape}');
  expect(screen.getByRole('status')).toHaveTextContent('Cancel');
});

test('the frame preserves click and transition callbacks and focuses the requested field', async () => {
  const calls: string[] = [];
  const callbacks = (name: string) => ({
    onEnter: () => calls.push(name + ' enter'),
    onEntering: () => calls.push(name + ' entering'),
    onEntered: () => calls.push(name + ' entered'),
    onExit: () => calls.push(name + ' exit'),
    onExiting: () => calls.push(name + ' exiting'),
    onExited: () => calls.push(name + ' exited'),
  });
  const dialog = (open: boolean) => (
    <ModalDialog
      inset
      title="Edit"
      dialogProps={{
        open,
        transitionDuration: 0,
        TransitionProps: callbacks('legacy'),
        slotProps: {
          paper: { 'aria-label': 'Edit fields' },
          transition: () => callbacks('slot'),
        },
        onClick: () => calls.push('clicked'),
      }}
    >
      <div className="no-paper-form">
        <input aria-label="First" />
        <div data-dialog-focus>
          <input aria-label="Requested" />
        </div>
      </div>
    </ModalDialog>
  );
  const { rerender } = render(dialog(true));
  await waitFor(() => expect(calls).toContain('slot entered'));
  expect(screen.getByLabelText('Requested')).toHaveFocus();
  expect(screen.getByRole('dialog')).toHaveAttribute(
    'aria-label',
    'Edit fields',
  );
  await userEvent.click(screen.getByRole('dialog'));
  rerender(dialog(false));
  await waitFor(() => expect(calls).toContain('slot exited'));
  expect(calls).toEqual([
    'legacy enter',
    'slot enter',
    'legacy entering',
    'slot entering',
    'legacy entered',
    'slot entered',
    'clicked',
    'legacy exit',
    'slot exit',
    'legacy exiting',
    'slot exiting',
    'legacy exited',
    'slot exited',
  ]);
});

test('Close uses the same action as Escape in a dialog with Cancel', async () => {
  const choices: number[] = [];
  render(
    <ModalDialog
      title="Apply styles"
      dialogProps={{ open: true }}
      buttons={['Cancel', 'Apply']}
      handleAction={(index) => choices.push(index)}
    >
      <input aria-label="Width" />
    </ModalDialog>,
  );
  await userEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(choices).toEqual([0]);
});

test('a host can supply the content and decide how the dialog closes', async () => {
  const reasons: string[] = [];
  render(
    <ModalDialog
      title="Host"
      buttons={['Cancel']}
      dialogProps={{
        open: true,
        children: <span>Details</span>,
        onClose: (_, reason) => reasons.push(reason),
      }}
    />,
  );
  expect(screen.getByText('Details')).toBeVisible();
  await userEvent.keyboard('{Escape}');
  await userEvent.click(screen.getByRole('button', { name: 'Close' }));
  expect(reasons).toEqual(['escapeKeyDown', 'escapeKeyDown']);
});

test('a host with its own actions needs a dismissal target for Close', () => {
  render(
    <ModalDialog title="Review" buttons={[]} dialogProps={{ open: true }}>
      <button>Continue</button>
    </ModalDialog>,
  );
  expect(screen.queryByRole('button', { name: /Close/ })).toBeNull();
});

test('Close follows the availability of the form cancel action', async () => {
  const choices: string[] = [];
  function Form({ busy }: { busy: boolean }) {
    return (
      <ModalDialog title="Edit" buttons={[]} dialogProps={{ open: true }}>
        <button
          data-dialog-cancel
          disabled={busy}
          onClick={() => choices.push('cancel')}
        >
          Cancel
        </button>
      </ModalDialog>
    );
  }
  const { rerender } = render(<Form busy />);
  const close = await screen.findByRole('button', { name: 'Close' });
  expect(close).toBeDisabled();
  await userEvent.keyboard('{Escape}');
  expect(choices).toEqual([]);
  rerender(<Form busy={false} />);
  const current = () => screen.getByRole('button', { name: 'Close' });
  await waitFor(() => expect(current()).toBeEnabled());
  await userEvent.click(current());
  expect(choices).toEqual(['cancel']);
});
