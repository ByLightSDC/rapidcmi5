import '@testing-library/jest-dom';
import { createElement } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createProductTheme } from '@rapid-cmi5/ui';
import { ThemeProvider } from '@mui/material/styles';
import meta, { SavedSignIn } from './CloneDialog.stories';

describe('Clone stories', () => {
  it('never show the sign-in in the preview of the request', async () => {
    if (!meta.component) throw new Error('The stories have no component.');
    render(
      <ThemeProvider theme={createProductTheme('light')}>
        {createElement(meta.component, SavedSignIn.args)}
      </ThemeProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByRole('textbox', { name: /Repository URL/ }));
    await user.paste('https://git.example.com/networks.git');
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    const preview = screen.getByTestId('request');
    expect(preview).toHaveTextContent('"hasSignIn": true');
    expect(preview).not.toHaveTextContent('ann');
    expect(preview).not.toHaveTextContent('password');
  });
});
