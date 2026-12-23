import '@testing-library/jest-dom';
import { createElement } from 'react';
import {
  render,
  screen,
  waitForElementToBeRemoved,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createProductTheme } from '@rapid-cmi5/ui';
import { ThemeProvider } from '@mui/material/styles';
import meta, { Web } from './NewProjectDialog.stories';

function openStory() {
  if (!meta.component) throw new Error('The stories have no component.');
  render(
    <ThemeProvider theme={createProductTheme('light')}>
      {createElement(meta.component, Web.args)}
    </ThemeProvider>,
  );
  return userEvent.setup();
}

const field = (name: RegExp) => screen.getByRole('textbox', { name });
const button = (name: string) => screen.getByRole('button', { name });

describe('New project stories', () => {
  it('never show the sign-in in the preview of the request', async () => {
    const user = openStory();
    await user.type(field(/Project name/), 'Networks');
    await user.click(button('Advanced'));
    await user.type(field(/Remote URL/), 'https://example.com/a.git');
    await user.type(field(/User name/), 'dummy-user');
    await user.type(
      screen.getByLabelText(/Personal access token/, { selector: 'input' }),
      'dummy-marker',
    );
    await user.click(button('Create'));
    const preview = screen.getByTestId('request');
    expect(preview).toHaveTextContent('"name": "networks"');
    expect(preview).not.toHaveTextContent('dummy-marker');
    expect(preview).not.toHaveTextContent('dummy-user');
  });

  it.each([
    'https://example.com:bad/a',
    'http://example.com/a',
    'https://ann@example.com/a',
  ])('show a problem on the field for %s', async (url) => {
    const user = openStory();
    await user.type(field(/Project name/), 'Networks');
    await user.click(button('Advanced'));
    await user.click(field(/Remote URL/));
    await user.paste(url);
    await user.click(button('Create'));
    expect(field(/Remote URL/)).toBeInvalid();
    expect(field(/Remote URL/)).toHaveFocus();
    expect(screen.getByTestId('request')).toBeEmptyDOMElement();
  });

  it('keep the fields and the focus through the Git account settings', async () => {
    const user = openStory();
    await user.type(field(/Project name/), 'Networks');
    await user.click(button('Advanced'));
    await user.type(field(/Description/), 'Two lines');
    await user.click(button('Open Git account settings'));
    expect(
      screen.getByRole('dialog', { name: 'Git account' }),
    ).toBeInTheDocument();
    await user.click(button('Back to the project'));
    await waitForElementToBeRemoved(() =>
      screen.queryByRole('dialog', { name: 'Git account' }),
    );
    expect(field(/Project name/)).toHaveValue('Networks');
    expect(field(/Description/)).toHaveValue('Two lines');
    expect(button('Open Git account settings')).toHaveFocus();
  });
});
