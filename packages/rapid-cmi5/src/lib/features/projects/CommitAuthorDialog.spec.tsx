import '@testing-library/jest-dom';
import { useState } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createProductTheme } from '@rapid-cmi5/ui';
import { ThemeProvider } from '@mui/material/styles';
import { CommitAuthor, CommitAuthorDialog } from './CommitAuthorDialog';

function setup(gitAccount?: CommitAuthor) {
  const onAnswer = jest.fn();
  const onCancel = jest.fn();
  render(
    <ThemeProvider theme={createProductTheme('light')}>
      <CommitAuthorDialog
        open
        gitAccount={gitAccount}
        onAnswer={onAnswer}
        onCancel={onCancel}
      />
    </ThemeProvider>,
  );
  return { onAnswer, onCancel, user: userEvent.setup() };
}

const nameField = () => screen.getByRole('textbox', { name: /Author name/ });
const emailField = () => screen.getByRole('textbox', { name: /Author email/ });

describe('Commit author dialog', () => {
  it('asks for both parts and focuses the missing one', async () => {
    const { onAnswer, user } = setup();
    expect(nameField()).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(nameField()).toHaveAccessibleDescription('Enter your name.');
    await user.type(nameField(), 'Ann{Enter}');
    expect(emailField()).toHaveFocus();
    expect(emailField()).toHaveAccessibleDescription('Enter your email.');
    await user.type(emailField(), 'ann{Enter}');
    expect(emailField()).toHaveAccessibleDescription(
      'Enter an email address such as name@example.com.',
    );
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it('starts from the Git account and answers once', async () => {
    const { onAnswer, user } = setup({ name: 'Ann', email: 'ann@example.com' });
    await user.keyboard('{Enter}{Enter}');
    await user.click(screen.getByRole('button', { name: 'Commit' }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    expect(onAnswer).toHaveBeenCalledWith({
      name: 'Ann',
      email: 'ann@example.com',
    });
  });

  it.each(['Escape', 'Cancel'])('commits nothing after %s', async (way) => {
    const { onAnswer, onCancel, user } = setup();
    if (way === 'Escape') await user.keyboard('{Escape}');
    else await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onAnswer).not.toHaveBeenCalled();
  });

  it.each(['{Escape}', 'Ann{Tab}ann@example.com{Enter}'])(
    'returns the focus to the button that opened it after %s',
    async (keys) => {
      function Opener() {
        const [open, setOpen] = useState(false);
        return (
          <ThemeProvider theme={createProductTheme('light')}>
            <button onClick={() => setOpen(true)}>Open</button>
            <CommitAuthorDialog
              open={open}
              onAnswer={() => setOpen(false)}
              onCancel={() => setOpen(false)}
            />
          </ThemeProvider>
        );
      }
      const user = userEvent.setup();
      render(<Opener />);
      await user.click(screen.getByRole('button', { name: 'Open' }));
      await user.keyboard(keys);
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open' })).toHaveFocus();
    },
  );
});
