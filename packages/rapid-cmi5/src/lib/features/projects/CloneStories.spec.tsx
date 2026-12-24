import '@testing-library/jest-dom';
import { ComponentProps, createElement } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createProductTheme } from '@rapid-cmi5/ui';
import { ThemeProvider } from '@mui/material/styles';
import meta, { SavedSignIn, Web } from './CloneDialog.stories';

const marker = 'zz-marker';

function openStory(args: ComponentProps<NonNullable<typeof meta.component>>) {
  if (!meta.component) throw new Error('The stories have no component.');
  render(
    <ThemeProvider theme={createProductTheme('light')}>
      {createElement(meta.component, args)}
    </ThemeProvider>,
  );
  return userEvent.setup();
}

type User = ReturnType<typeof userEvent.setup>;

/** Fills a field in one step, because no case here is about typing. */
async function fill(user: User, element: HTMLElement, text: string) {
  await user.click(element);
  await user.paste(text);
}

const enterUrl = (user: User) =>
  fill(
    user,
    screen.getByRole('textbox', { name: /Repository URL/ }),
    'https://git.example.com/networks.git',
  );

const accessField = () =>
  screen.getByLabelText(/Personal access token/, { selector: 'input' });

async function cloned() {
  await waitFor(() =>
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
  );
  return screen.getByTestId('request');
}

describe('Clone stories', () => {
  it('never show a typed sign-in in the preview of the request', async () => {
    const user = openStory(Web.args ?? {});
    await enterUrl(user);
    await user.click(screen.getByRole('button', { name: 'Advanced' }));
    await fill(
      user,
      screen.getByRole('textbox', { name: /User name/ }),
      'zz-user',
    );
    await fill(user, accessField(), marker);
    await user.keyboard('{Enter}');
    const preview = await cloned();
    expect(preview).toHaveTextContent('"hasSignIn": true');
    expect(document.body.innerHTML).not.toContain(marker);
    expect(document.body.innerHTML).not.toContain('zz-user');
  });

  it('never show a saved sign-in in the preview of the request', async () => {
    const user = openStory(SavedSignIn.args ?? {});
    await enterUrl(user);
    const saved = accessField().getAttribute('value') ?? '';
    expect(saved).not.toBe('');
    await user.keyboard('{Enter}');
    expect(await cloned()).toHaveTextContent('"hasSignIn": true');
    expect(document.body.innerHTML).not.toContain(saved);
  });

  it('answer again after the dialog is opened again', async () => {
    const user = openStory(Web.args ?? {});
    for (let round = 0; round < 2; round++) {
      await enterUrl(user);
      await user.keyboard('{Enter}');
      await cloned();
      await user.click(screen.getByRole('button', { name: 'Clone' }));
    }
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});
