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

let casesDone = 0;
afterEach(() => {
  casesDone += 1;
});

/**
 * A user who stops when the case is over. A case that runs out of time is not
 * stopped by Jest, and would go on typing into the dialog of the next case.
 */
function setupUser() {
  const startedIn = casesDone;
  return userEvent.setup({
    // The user waits for this before the next action, and an error here ends
    // them. The check comes after its own timer, so that no case can end
    // between the check and a click or a key.
    advanceTimers: async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      if (startedIn !== casesDone) throw new Error('This case is over.');
    },
  });
}

/**
 * Fills a field in one step, for a case that is not about the typing. Every
 * typed character renders the whole form again, which is slow in a test.
 */
async function fill(
  user: ReturnType<typeof setupUser>,
  element: HTMLElement,
  text: string,
) {
  await user.click(element);
  // Unlike a click or a key, a paste does not wait or check first, and a case
  // can run out of time just after the click. The field is gone once the next
  // case has started, so this keeps the text out of that case's dialog.
  if (!element.isConnected) throw new Error('This case is over.');
  await user.paste(text);
}

function openStory() {
  if (!meta.component) throw new Error('The stories have no component.');
  render(
    <ThemeProvider theme={createProductTheme('light')}>
      {createElement(meta.component, Web.args)}
    </ThemeProvider>,
  );
  return setupUser();
}

const field = (name: RegExp) => screen.getByRole('textbox', { name });
const button = (name: string) => screen.getByRole('button', { name });

describe('New project stories', () => {
  it('never show the sign-in in the preview of the request', async () => {
    const user = openStory();
    // The last character of a field is typed where a lost focus would show.
    await fill(user, field(/Project name/), 'Network');
    await user.keyboard('s');
    await user.click(button('Advanced'));
    const url = field(/Remote URL/);
    await fill(user, url, 'https://example.com/a.gi');
    await user.keyboard('t');
    expect(url).toHaveValue('https://example.com/a.git');
    await fill(user, field(/User name/), 'dummy-user');
    await fill(
      user,
      screen.getByLabelText(/Personal access token/, { selector: 'input' }),
      'dummy-marker',
    );
    await user.click(button('Create project'));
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
    await fill(user, field(/Project name/), 'Networks');
    await user.click(button('Advanced'));
    await fill(user, field(/Remote URL/), url);
    await user.click(button('Create project'));
    expect(field(/Remote URL/)).toBeInvalid();
    expect(field(/Remote URL/)).toHaveFocus();
    expect(screen.getByTestId('request')).toBeEmptyDOMElement();
  });

  it('keep the fields and the focus through the Git account settings', async () => {
    const user = openStory();
    await fill(user, field(/Project name/), 'Network');
    await user.keyboard('s');
    await user.click(button('Advanced'));
    await fill(user, field(/Description/), 'Two line');
    await user.keyboard('s');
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
