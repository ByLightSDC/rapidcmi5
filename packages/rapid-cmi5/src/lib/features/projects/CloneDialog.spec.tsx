import '@testing-library/jest-dom';
import { useState } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createProductTheme, productTokens } from '@rapid-cmi5/ui';
import { ThemeProvider } from '@mui/material/styles';
import {
  CloneDialog,
  CloneDialogProps,
  ClonedProject,
  CloneOutcome,
  CloneProgress,
} from './CloneDialog';

// Specs cannot load the Markdown of the real help window.
jest.mock('./ProjectHelpDialog', () => ({
  ProjectHelpDialog: ({
    topic,
    onClose,
  }: {
    topic: string;
    onClose: () => void;
  }) => <button onClick={onClose}>Close the help for {topic}</button>,
}));

/** Stands for a password or a token. No host or message holds this text. */
const marker = 'zz-marker';
const repo = 'https://git.example.com/team/networks.git';
const complete: ClonedProject = {
  name: 'networks',
  place: 'Documents/networks',
  missing: 'settings',
};
const incomplete: ClonedProject = {
  ...complete,
  missing: 'files',
  received: { done: 120, total: 480 },
};
const saved = [
  { origin: 'https://git.example.com', user: 'ann', password: 'x' },
];
const signInAsked: CloneOutcome = {
  kind: 'sign-in',
  pickedFolder: 'Documents',
};

/** A clone that the test answers when it wants to. */
function heldCall() {
  let answer: (outcome: CloneOutcome) => void = () => undefined;
  let report: (progress: CloneProgress) => void = () => undefined;
  const call = jest.fn(
    (_what: unknown, onProgress: (progress: CloneProgress) => void) => {
      report = onProgress;
      return new Promise<CloneOutcome>((resolve) => {
        answer = resolve;
      });
    },
  );
  return {
    call,
    report: (progress: CloneProgress) => act(() => report(progress)),
    answer: (outcome: CloneOutcome) => act(async () => answer(outcome)),
  };
}

/** A clone that gives these answers in turn. */
function answers(...outcomes: CloneOutcome[]) {
  const call = jest.fn<
    Promise<CloneOutcome>,
    Parameters<CloneDialogProps['onClone']>
  >();
  outcomes.forEach((outcome) => call.mockResolvedValueOnce(outcome));
  return call;
}

function setup(changed: Partial<CloneDialogProps> = {}) {
  const props = {
    open: true,
    host: {
      kind: 'web' as const,
      canPickFolder: true,
      browserSentence: 'Kept only in this browser.',
    },
    takenNames: ['Old course'],
    onClone: answers({ kind: 'done' }),
    onRetry: jest.fn(async () => ({ kind: 'done' as const })),
    onStop: jest.fn(),
    onOpenGitAccount: jest.fn(),
    offerRememberSignIn: true,
    onClose: jest.fn(),
    ...changed,
  };
  const theme = createProductTheme('light');
  const tree = (next: Partial<CloneDialogProps> = {}) => (
    <ThemeProvider theme={theme}>
      <CloneDialog {...props} {...next} />
    </ThemeProvider>
  );
  const view = render(tree());
  return {
    props,
    user: userEvent.setup(),
    update: (next: Partial<CloneDialogProps>) => view.rerender(tree(next)),
  };
}

type User = ReturnType<typeof userEvent.setup>;
const field = (name: RegExp) => screen.getByRole('textbox', { name });
const urlField = () => field(/Repository URL/);
const nameField = () => field(/Project name/);
const userField = () => field(/User name/);
const accessField = () =>
  screen.getByLabelText(/Personal access token/, { selector: 'input' });
const button = (name: string) => screen.getByRole('button', { name });
const advanced = () => button('Advanced');
const remember = () =>
  screen.getByRole('checkbox', { name: 'Remember for this server' });
const place = (name: RegExp) => screen.getByRole('radio', { name });

/** Returns what the dialog handed to its host for this try. */
const requestOf = (
  { onClone }: Pick<CloneDialogProps, 'onClone'>,
  call: number,
) => jest.mocked(onClone).mock.calls[call][0];

/** Fills a field in one step, for the cases that are not about typing. */
async function fill(user: User, element: HTMLElement, text: string) {
  await user.click(element);
  await user.paste(text);
}

const enterUrl = (user: User, url = repo) => fill(user, urlField(), url);

/**
 * Returns the colour that a browser would paint, from the style rules on the
 * page. The computed style of the test browser ignores which rule is stronger.
 */
function painted(
  root: HTMLElement | null,
  part: string,
  property: 'color' | 'border-color',
) {
  const element = root?.querySelector(part);
  if (!element) throw new Error(`The field has no ${part}.`);
  const winner = Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .flatMap((rule) =>
      rule instanceof CSSStyleRule && rule.style.getPropertyValue(property)
        ? rule.selectorText
            .split(',')
            .filter(
              (selector) =>
                !selector.includes('::') && element.matches(selector),
            )
            .map((selector) => ({
              strength: (selector.replace(/:not\(/g, '(').match(/[.:[]/g) ?? [])
                .length,
              value: rule.style.getPropertyValue(property),
            }))
        : [],
    )
    // A later rule wins over an equal one.
    .reduce((best, next) => (next.strength >= best.strength ? next : best), {
      strength: 0,
      value: '',
    });
  return winner.value.toLowerCase();
}

/** Returns the outline that the styles of the page give a focused element. */
function focusRing(element: HTMLElement) {
  const state = ':focus-visible';
  return Array.from(document.styleSheets)
    .flatMap((sheet) => Array.from(sheet.cssRules))
    .flatMap((rule) =>
      rule instanceof CSSStyleRule &&
      rule.selectorText.endsWith(state) &&
      element.matches(rule.selectorText.slice(0, -state.length))
        ? [
            {
              line: rule.style.getPropertyValue('outline'),
              colour: rule.style.getPropertyValue('outline-color'),
              offset: rule.style.getPropertyValue('outline-offset'),
            },
          ]
        : [],
    );
}

const { focusWidth, accent } = productTokens;
const kitRing = [
  {
    line: `${focusWidth}px solid`,
    colour: accent.light.interactive,
    offset: `${focusWidth}px`,
  },
];

/** The painted colours of everything that marks the problem of the URL field. */
function urlColours() {
  const root = urlField().closest<HTMLElement>('[data-focus]');
  return {
    message: painted(root, '.MuiFormHelperText-root', 'color'),
    label: painted(root, '.MuiFormLabel-root', 'color'),
    asterisk: painted(root, '.MuiFormLabel-asterisk', 'color'),
    border: painted(root, '.MuiOutlinedInput-notchedOutline', 'border-color'),
  };
}

const allIn = (colour: string) => ({
  message: colour.toLowerCase(),
  label: colour.toLowerCase(),
  asterisk: colour.toLowerCase(),
  border: colour.toLowerCase(),
});

/** Enters a URL and presses Enter, which also gives the name. */
async function clone(user: User, url = repo) {
  await enterUrl(user, url);
  await user.keyboard('{Enter}');
}

async function focusedAlert() {
  const alert = await screen.findByRole('alert');
  await waitFor(() => expect(alert).toHaveFocus());
  return alert;
}

describe('Clone dialog, what it asks', () => {
  it('asks only for the URL, the name and the place on the web', () => {
    setup();
    expect(screen.getAllByRole('textbox')).toEqual([urlField(), nameField()]);
    expect(urlField()).toHaveFocus();
    expect(urlField()).toBeRequired();
    expect(nameField()).toBeRequired();
    expect(place(/In a folder on this computer/)).toBeChecked();
    expect(advanced()).toHaveAttribute('aria-expanded', 'false');
    expect(button('Clone')).toBeEnabled();
  });

  it('clones with Enter in the URL, without branch, sign-in or author', async () => {
    const { props, user } = setup();
    await clone(user);
    expect(props.onClone).toHaveBeenCalledTimes(1);
    expect(requestOf(props, 0)).toEqual({
      url: repo,
      name: 'networks',
      place: 'folder',
      usePickedFolder: false,
      branch: undefined,
      signIn: undefined,
      author: undefined,
      shallow: false,
    });
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
  });

  it('suggests a name for a URL without .git and keeps a typed one', async () => {
    const { user } = setup();
    await enterUrl(user, 'https://git.example.com/team/Networks');
    await user.tab();
    expect(nameField()).toHaveValue('Networks');
    expect(nameField()).toHaveAccessibleDescription('Folder: networks');
    await user.clear(nameField());
    await user.type(nameField(), 'Mine');
    await user.type(urlField(), '2');
    await user.tab();
    expect(nameField()).toHaveValue('Mine');
  });

  it('names the place on desktop instead of asking for it', async () => {
    const { props, user } = setup({ host: { kind: 'desktop' } });
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    await enterUrl(user);
    await user.tab();
    expect(
      screen.getByText('Saved in your RapidCMI5 folder as networks.'),
    ).toBeVisible();
    await user.click(button('Clone'));
    expect(requestOf(props, 0).place).toBe('desktop');
  });

  it('clones into the browser without a folder picker', async () => {
    const { props, user } = setup({
      host: {
        kind: 'web',
        canPickFolder: false,
        browserSentence: 'Kept only in this browser.',
      },
    });
    expect(place(/In a folder on this computer/)).toBeDisabled();
    await clone(user);
    expect(requestOf(props, 0).place).toBe('browser');
  });

  it('hands on what was entered under Advanced', async () => {
    const { props, user } = setup();
    await enterUrl(user);
    await user.click(advanced());
    await fill(user, field(/Branch/), 'draft');
    await user.click(screen.getByRole('checkbox', { name: 'Shallow clone' }));
    await user.click(button('Clone'));
    expect(requestOf(props, 0)).toMatchObject({
      branch: 'draft',
      shallow: true,
    });
  });

  it('opens the help about access tokens and keeps the form', async () => {
    const { user } = setup();
    await enterUrl(user);
    await user.click(advanced());
    await user.click(button('How to get an access token'));
    // The help is outside the dialog here, which hides it from the page.
    act(() => screen.getByText('Close the help for clone').click());
    expect(screen.queryByText('Close the help for clone')).toBeNull();
    expect(urlField()).toHaveValue(repo);
  });
});

describe('Clone dialog, errors', () => {
  it('names the problem of each field and focuses the first', async () => {
    const { props, user } = setup();
    await user.click(button('Clone'));
    expect(urlField()).toHaveFocus();
    expect(urlField()).toHaveAccessibleDescription(
      'Enter the URL of the repository.',
    );
    expect(nameField()).toBeInvalid();
    expect(props.onClone).not.toHaveBeenCalled();
  });

  it('refuses http on its field', async () => {
    const { props, user } = setup();
    await clone(user, 'http://git.example.com/a');
    expect(urlField()).toHaveFocus();
    expect(urlField()).toHaveAccessibleDescription('Must start with https://');
    expect(nameField()).toHaveValue('');
    expect(props.onClone).not.toHaveBeenCalled();
  });

  it.each([
    ['a user and a password', `https://ann:${marker}@git.example.com/a.git`],
    ['a user in the path', `https://a/${marker}@git.example.com`],
  ])('takes a URL with %s out of the field', async (_label, url) => {
    const { props, user } = setup();
    await enterUrl(user, url);
    expect(urlField()).toHaveValue('');
    expect(urlField()).toHaveFocus();
    expect(urlField()).toHaveAccessibleDescription(
      /^The URL held a user name or a password, so it was removed/,
    );
    await user.keyboard('{Enter}');
    expect(props.onClone).not.toHaveBeenCalled();
    expect(nameField()).toHaveValue('');
    expect(document.body.innerHTML).not.toContain(marker);
    await clone(user);
    expect(JSON.stringify(requestOf(props, 0))).not.toContain(marker);
    expect(requestOf(props, 0).name).toBe('networks');
  });

  it('takes no name from a URL that cannot be used', async () => {
    const { user } = setup();
    await enterUrl(user, `https://git.example.com/${marker}?a`);
    await user.tab();
    expect(nameField()).toHaveValue('');
    expect(nameField()).not.toHaveAccessibleDescription();
  });

  it('is amber for input to correct and red for what failed', async () => {
    const { user } = setup({
      onClone: answers({ kind: 'failed', reason: 'not-found' }),
    });
    const { warning, error } = createProductTheme('light').palette;
    await user.click(button('Clone'));
    expect(urlColours()).toEqual(allIn(warning.main));
    await enterUrl(user, `https://ann:${marker}@git.example.com/a`);
    expect(urlField()).toHaveAccessibleDescription(/^The URL held/);
    expect(urlColours()).toEqual(allIn(warning.main));
    await clone(user);
    await screen.findByText(/^No repository was found/);
    expect(urlColours()).toEqual(allIn(error.main));
  });

  it('refuses a name that a project already has', async () => {
    const { props, user } = setup();
    await clone(user, 'https://git.example.com/old-course.git');
    expect(nameField()).toHaveFocus();
    expect(nameField()).toHaveAccessibleDescription(
      'A project already has this name. Choose a different name. Folder: old-course',
    );
    expect(props.onClone).not.toHaveBeenCalled();
  });

  it('opens Advanced for an error inside it', async () => {
    const { user } = setup();
    await enterUrl(user);
    await user.click(advanced());
    await fill(user, field(/Branch/), 'two words');
    await user.click(advanced());
    await user.click(button('Clone'));
    expect(advanced()).toHaveAttribute('aria-expanded', 'true');
    expect(field(/Branch/)).toHaveFocus();
    expect(field(/Branch/)).toBeInvalid();
  });

  it('shows a repository that was not found on the URL', async () => {
    const { user } = setup({
      onClone: answers({ kind: 'failed', reason: 'not-found' }),
    });
    await clone(user);
    await waitFor(() => expect(urlField()).toHaveFocus());
    expect(urlField()).toHaveAccessibleDescription(/^No repository was found/);
    await user.type(urlField(), '2');
    expect(urlField()).toBeValid();
  });

  it('says in plain words that a browser may not reach the server', async () => {
    const { props, user } = setup({
      onClone: answers(
        { kind: 'failed', reason: 'unreachable', pickedFolder: 'Documents' },
        { kind: 'done' },
      ),
    });
    await clone(user);
    expect(await focusedAlert()).toHaveTextContent(
      "Couldn't reach git.example.com. This server may not allow cloning from a browser. Check your connection, or use the desktop app.",
    );
    expect(urlField()).toHaveValue(repo);
    expect(urlField()).toBeValid();
    await user.click(button('Try again'));
    expect(requestOf(props, 1).usePickedFolder).toBe(true);
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
  });

  it('does not mention a browser on desktop', async () => {
    const { user } = setup({
      host: { kind: 'desktop' },
      onClone: answers({ kind: 'failed', reason: 'unreachable' }),
    });
    await clone(user);
    const alert = await focusedAlert();
    expect(alert).toHaveTextContent(
      "Couldn't reach git.example.com. Check your connection and the repository URL.",
    );
    expect(alert).not.toHaveTextContent('browser');
  });

  describe('a text of the host that holds a token', () => {
    const held = `https://ann:${marker}@git.example.com/a`;
    const other = { kind: 'failed', reason: 'other', message: 'No.' } as const;
    // The last value is the token that was sent, and is empty in the other cases.
    it.each<[string, CloneOutcome, string, string]>([
      [
        'the message',
        { ...other, message: `${held} broke off.` },
        'broke off',
        '',
      ],
      [
        'the message alone',
        { ...other, message: `Bad ${marker}` },
        'Bad …',
        marker,
      ],
      [
        'the encoded token',
        { ...other, message: `Bad ${marker}%2F1` },
        'Bad …',
        `${marker}/1`,
      ],
      [
        'the message of a field',
        { ...other, field: 'name', message: held },
        '',
        '',
      ],
      [
        'the place that is left',
        { ...other, leftAt: held },
        'left at https',
        '',
      ],
      [
        'the token as a folder',
        { ...other, leftAt: `a/${marker}` },
        'at a/…',
        marker,
      ],
      ['the picked folder', { ...other, pickedFolder: held }, 'No.', ''],
      [
        'the place of a part',
        { ...other, created: { ...complete, place: held } },
        'Cloned to https://git.example.com/a, but',
        '',
      ],
      [
        'the place of a stopped clone',
        { kind: 'cancelled', created: { ...incomplete, place: held } },
        'Stopped. https://git.example.com/a holds',
        '',
      ],
    ])('shows none in %s', async (_label, outcome, words, sent) => {
      const { props, user } = setup({ onClone: answers(outcome) });
      await enterUrl(user);
      if (sent) {
        await user.click(advanced());
        await fill(user, userField(), 'ann');
        await fill(user, accessField(), sent);
      }
      await user.click(urlField());
      await user.keyboard('{Enter}');
      await waitFor(() => expect(props.onClone).toHaveBeenCalledTimes(1));
      if (words) {
        expect(await focusedAlert()).toHaveTextContent(words);
      } else {
        await waitFor(() => expect(nameField()).toHaveFocus());
      }
      expect(screen.getByRole('dialog')).not.toHaveTextContent(marker);
      if ('created' in outcome && outcome.created) {
        await user.click(
          screen.getByRole('button', { name: /^(Retry|Finish)/ }),
        );
        // The host gets back what it named, and not the text on the screen.
        expect(jest.mocked(props.onRetry).mock.calls[0]).toContain(
          outcome.created,
        );
      }
    });
  });

  it('shows a failure of the place on its group', async () => {
    const { user } = setup({
      onClone: answers({
        kind: 'failed',
        reason: 'other',
        field: 'place',
        message: 'The folder cannot be written.',
      }),
    });
    await clone(user);
    await waitFor(() =>
      expect(place(/In a folder on this computer/)).toHaveFocus(),
    );
    expect(
      screen.getByRole('radiogroup', { name: /Where/ }),
    ).toHaveAccessibleDescription('The folder cannot be written.');
  });

  it('shows a failure of the place on desktop, which has no such field', async () => {
    const { user } = setup({
      host: { kind: 'desktop' },
      onClone: answers({
        kind: 'failed',
        reason: 'other',
        field: 'place',
        message: 'The projects folder cannot be written.',
      }),
    });
    await clone(user);
    expect(await focusedAlert()).toHaveTextContent(
      'The projects folder cannot be written.',
    );
  });

  it('reports a clone that broke without an answer', async () => {
    const { user } = setup({
      onClone: jest.fn(async () => {
        throw new Error('lost');
      }),
    });
    await clone(user);
    expect(await focusedAlert()).toHaveTextContent(
      'it is not known what was received',
    );
  });
});

describe('Clone dialog, sign-in', () => {
  it('opens the fields after the server asked and keeps everything else', async () => {
    const { props, user } = setup({
      onClone: answers(signInAsked, { kind: 'done' }),
    });
    await enterUrl(user);
    await user.click(advanced());
    await fill(user, field(/Branch/), 'draft');
    await user.click(advanced());
    await user.click(button('Clone'));
    await waitFor(() => expect(userField()).toHaveFocus());
    expect(advanced()).toHaveAttribute('aria-expanded', 'true');
    expect(userField()).toHaveAccessibleDescription(
      'This server asks you to sign in.',
    );
    expect(urlField()).toHaveValue(repo);
    expect(nameField()).toHaveValue('networks');
    expect(field(/Branch/)).toHaveValue('draft');
    expect(screen.getByText('You chose Documents.')).toBeVisible();

    await fill(user, userField(), 'ann');
    await fill(user, accessField(), 'x');
    expect(remember()).not.toBeChecked();
    await user.keyboard('{Enter}');
    expect(requestOf(props, 1)).toMatchObject({
      branch: 'draft',
      usePickedFolder: true,
      signIn: {
        origin: 'https://git.example.com',
        user: 'ann',
        password: 'x',
        remember: false,
      },
    });
  });

  it('says that a sign-in was refused and takes a corrected one', async () => {
    const { props, user } = setup({
      onClone: answers(signInAsked, { kind: 'done' }),
    });
    await enterUrl(user);
    await user.click(advanced());
    await fill(user, userField(), 'ann');
    await fill(user, accessField(), 'x');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(accessField()).toHaveFocus());
    expect(accessField()).toHaveAccessibleDescription(
      'This server refused the sign-in. Check the user name and the token.',
    );
    await user.type(accessField(), 'y');
    await user.click(remember());
    await user.click(button('Clone'));
    expect(requestOf(props, 1).signIn).toMatchObject({
      password: 'xy',
      remember: true,
    });
  });

  it('shows no token of an earlier try in a later message', async () => {
    const { user } = setup({
      onClone: answers(signInAsked, {
        kind: 'failed',
        reason: 'other',
        message: `Bad ${marker} and new.`,
      }),
    });
    await enterUrl(user);
    await user.click(advanced());
    await fill(user, userField(), 'ann');
    await fill(user, accessField(), marker);
    await user.keyboard('{Enter}');
    await waitFor(() => expect(accessField()).toHaveFocus());
    await user.clear(accessField());
    await fill(user, accessField(), 'zz-second');
    await user.keyboard('{Enter}');
    expect(await focusedAlert()).toHaveTextContent('Bad … and new.');
  });

  it('does not ask the same server again without a sign-in', async () => {
    const { props, user } = setup({ onClone: answers(signInAsked) });
    await clone(user);
    await waitFor(() => expect(userField()).toHaveFocus());
    await user.keyboard('{Enter}');
    expect(userField()).toHaveFocus();
    expect(userField()).toBeInvalid();
    expect(accessField()).toHaveAccessibleDescription(
      'Enter a personal access token.',
    );
    expect(props.onClone).toHaveBeenCalledTimes(1);
  });

  it('asks for a folder again after another one is wanted', async () => {
    const { props, user } = setup({
      onClone: answers(signInAsked, { kind: 'done' }),
    });
    await clone(user);
    await waitFor(() => expect(userField()).toHaveFocus());
    await user.type(userField(), 'ann');
    await user.type(accessField(), 'x');
    await user.click(button('Choose another folder'));
    expect(place(/In a folder on this computer/)).toHaveFocus();
    await user.click(button('Clone'));
    expect(requestOf(props, 1).usePickedFolder).toBe(false);
  });

  it('fills in the saved account only for its own server', async () => {
    const { props, user } = setup({ savedSignIns: saved });
    await enterUrl(user, 'https://other.example/a.git');
    await user.click(advanced());
    expect(userField()).toHaveValue('');
    expect(accessField()).toHaveValue('');
    await user.clear(urlField());
    await enterUrl(user);
    expect(userField()).toHaveValue('ann');
    expect(userField()).toHaveAccessibleDescription(
      'Saved for git.example.com.',
    );
    expect(accessField()).toHaveValue('x');
    expect(remember()).toBeDisabled();
    await user.click(button('Clone'));
    expect(requestOf(props, 0).signIn).toEqual({
      ...saved[0],
      remember: false,
    });
  });

  it.each([
    ['a complete URL', repo],
    ['a URL without a path', 'https://git.example.com'],
  ])(
    'drops the sign-in and its consent when the server changes from %s',
    async (_label, from) => {
      const { props, user } = setup();
      await enterUrl(user, from);
      await user.click(advanced());
      await fill(user, userField(), 'ann');
      await fill(user, accessField(), 'x');
      await user.click(remember());
      await user.clear(urlField());
      await enterUrl(user, 'https://other.example/a.git');
      expect(userField()).toHaveValue('');
      expect(userField()).toHaveAccessibleDescription(/^Cleared because/);
      expect(accessField()).toHaveValue('');
      expect(remember()).not.toBeChecked();
      await user.click(button('Clone'));
      expect(requestOf(props, 0).signIn).toBeUndefined();
    },
  );

  it('takes a sign-in only once the server is known', async () => {
    const { user } = setup();
    await user.click(advanced());
    expect(accessField()).toBeDisabled();
    expect(userField()).toHaveAccessibleDescription(
      'Enter the repository URL first.',
    );
    await enterUrl(user);
    expect(accessField()).toBeEnabled();
    // The token is masked, and a browser is not asked to make a new password.
    expect(accessField()).toHaveAttribute('type', 'password');
    expect(accessField()).toHaveAttribute('autocomplete', 'off');
  });

  it('tries another repository of the same server without a sign-in', async () => {
    const { props, user } = setup({
      onClone: answers(signInAsked, { kind: 'done' }),
    });
    await clone(user);
    await waitFor(() => expect(userField()).toHaveFocus());
    await user.clear(urlField());
    await clone(user, 'https://git.example.com/team/open.git');
    expect(props.onClone).toHaveBeenCalledTimes(2);
    expect(requestOf(props, 1).signIn).toBeUndefined();
  });
});

describe('Clone dialog, commit author', () => {
  const author = { name: 'Ann', email: 'ann@example.com' };

  it('is optional, comes from the Git account and is kept only when asked', async () => {
    const { props, user } = setup({ gitAccount: author });
    await user.click(advanced());
    expect(field(/Author name/)).toHaveValue('Ann');
    expect(field(/Author name/)).not.toBeRequired();
    await clone(user);
    expect(requestOf(props, 0).author).toEqual({
      ...author,
      remember: false,
    });
  });

  it('checks the form of a stated email', async () => {
    const { props, user } = setup();
    await user.click(advanced());
    await user.type(field(/Author email/), 'ann');
    await user.click(advanced());
    await clone(user);
    expect(field(/Author email/)).toHaveFocus();
    expect(field(/Author email/)).toBeInvalid();
    expect(props.onClone).not.toHaveBeenCalled();
  });

  it('is asked at its field while the host requires it', async () => {
    const { props, user } = setup({ requireCommitAuthor: true });
    await clone(user);
    expect(props.onClone).not.toHaveBeenCalled();
    expect(advanced()).toHaveAttribute('aria-expanded', 'true');
    expect(field(/Author name/)).toHaveFocus();
    expect(field(/Author name/)).toBeRequired();
    expect(field(/Author name/)).toHaveAccessibleDescription(
      'Enter your name.',
    );
    await fill(user, field(/Author name/), author.name);
    await fill(user, field(/Author email/), author.email);
    await user.keyboard('{Enter}');
    expect(requestOf(props, 0).author).toEqual({
      ...author,
      remember: false,
    });
  });

  describe('while the sign-in changes', () => {
    const ann = { name: 'Ann', email: 'ann@example.com' };
    const renewed = { name: 'Ann Married', email: 'married@example.com' };
    const nobody = { name: '', email: '' };
    const rememberAuthor = () =>
      screen.getByRole('checkbox', { name: 'Remember as my Git account' });
    const show = async () => {
      const dialog = setup({ gitAccount: ann, requireCommitAuthor: true });
      await enterUrl(dialog.user);
      await dialog.user.click(advanced());
      const type = async (name: RegExp, text: string) => {
        await dialog.user.clear(field(name));
        await fill(dialog.user, field(name), text);
      };
      const sent = async () => {
        await dialog.user.click(button('Clone'));
        return requestOf(dialog.props, 0).author;
      };
      return { ...dialog, type, sent };
    };

    it('clones with the author of the renewed sign-in', async () => {
      const { update, sent } = await show();
      update({ gitAccount: renewed });
      expect(await sent()).toEqual({ ...renewed, remember: false });
      expect(urlField()).toHaveValue(repo);
    });

    it('asks for an author after the sign-in ended', async () => {
      const { update, user, props } = await show();
      update({ gitAccount: nobody });
      await user.click(button('Clone'));
      expect(field(/Author name/)).toHaveAccessibleDescription(
        'Enter your name.',
      );
      expect(field(/Author email/)).toHaveValue('');
      expect(props.onClone).not.toHaveBeenCalled();
    });

    it('keeps what was typed and follows the sign-in for the rest', async () => {
      const { update, type, sent } = await show();
      await type(/Author name/, 'Pen Name');
      update({ gitAccount: renewed });
      expect(await sent()).toEqual({
        name: 'Pen Name',
        email: renewed.email,
        remember: false,
      });
    });

    it('keeps a typed value that a sign-in proposes too', async () => {
      const { update, type } = await show();
      await type(/Author email/, renewed.email);
      update({ gitAccount: renewed });
      update({ gitAccount: nobody });
      expect(field(/Author email/)).toHaveValue(renewed.email);
      expect(field(/Author name/)).toHaveValue('');
    });

    it('keeps a typed value that an earlier sign-in proposed', async () => {
      const { update, type, sent } = await show();
      await type(/Author email/, 'other');
      await type(/Author email/, ann.email);
      update({ gitAccount: renewed });
      expect(await sent()).toEqual({
        name: renewed.name,
        email: ann.email,
        remember: false,
      });
    });

    it('remembers only an author that the person saw when agreeing', async () => {
      const { update, type, user, sent } = await show();
      await user.click(rememberAuthor());
      update({ gitAccount: renewed });
      expect(rememberAuthor()).not.toBeChecked();
      await type(/Author name/, 'Pen Name');
      await type(/Author email/, 'pen@example.com');
      await user.click(rememberAuthor());
      update({ gitAccount: ann });
      expect(await sent()).toEqual({
        name: 'Pen Name',
        email: 'pen@example.com',
        remember: true,
      });
    });
  });

  it('opens the settings and keeps the fields', async () => {
    const { props, user } = setup();
    await enterUrl(user);
    await user.click(advanced());
    await user.click(button('Open Git account settings'));
    expect(props.onOpenGitAccount).toHaveBeenCalledTimes(1);
    expect(urlField()).toHaveValue(repo);
  });
});

describe('Clone dialog, while it clones', () => {
  it('clones once when two submits arrive before the next render', async () => {
    const held = heldCall();
    const { user } = setup({ onClone: held.call });
    await enterUrl(user);
    const form = urlField().closest('form');
    act(() => {
      form?.requestSubmit();
      form?.requestSubmit();
    });
    act(() => button('Cloning…').click());
    expect(held.call).toHaveBeenCalledTimes(1);
  });

  it('starts inside the event, as a folder picker needs', async () => {
    const held = heldCall();
    const { user } = setup({ onClone: held.call });
    await enterUrl(user);
    const form = urlField().closest('form');
    act(() => {
      form?.requestSubmit();
      expect(held.call).toHaveBeenCalledTimes(1);
    });
  });

  it('names each step, counts files and ignores Escape', async () => {
    const held = heldCall();
    const { props, user } = setup({ onClone: held.call });
    await clone(user);
    const status = screen.getByText('Cloning…', { selector: 'p' });
    expect(status).toHaveFocus();
    held.report({ step: 'connecting' });
    expect(status).toHaveTextContent('Connecting to git.example.com.');
    held.report({ step: 'receiving', done: 120 });
    expect(status).toHaveTextContent('Receiving files.');
    expect(screen.getByText('120')).toBeVisible();
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    held.report({ step: 'receiving', done: 120, total: 480 });
    jest.useFakeTimers();
    try {
      for (const elapsed of [300, 7700]) {
        act(() => {
          jest.advanceTimersByTime(elapsed);
        });
        const step = screen.getByRole('status');
        expect(step).toBeVisible();
        expect(step).toHaveTextContent('Receiving files.');
        expect(step.closest('[aria-busy="true"]')).toBeNull();
        expect(screen.getByText('120 of 480')).toBeVisible();
        expect(
          screen.getByRole('progressbar', { name: 'Files received' }),
        ).toHaveAttribute('aria-valuenow', '25');
      }
    } finally {
      jest.useRealTimers();
    }
    expect(status).not.toHaveTextContent('480');
    held.report({ step: 'opening' });
    expect(status).toHaveTextContent('Opening the project.');
    expect(urlField()).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('marks the focused step and message with the ring of the app', async () => {
    const held = heldCall();
    const { user } = setup({ onClone: held.call });
    await clone(user);
    await waitFor(() => expect(screen.getByRole('status')).toHaveFocus());
    expect(focusRing(screen.getByRole('status'))).toEqual(kitRing);
    await held.answer({ kind: 'failed', reason: 'unreachable' });
    expect(focusRing(await focusedAlert())).toEqual(kitRing);
  });

  it('returns to the form after a dismissed picker', async () => {
    const { props, user } = setup({ onClone: answers({ kind: 'cancelled' }) });
    await clone(user);
    await waitFor(() => expect(button('Clone')).toHaveFocus());
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(urlField()).toHaveValue(repo);
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('reports what was received after Cancel and can finish it', async () => {
    const held = heldCall();
    const { props, user, update } = setup({ onClone: held.call });
    await clone(user);
    await user.click(button('Cancel'));
    expect(props.onStop).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/^Stopping/)).toHaveFocus();
    expect(button('Cancel')).toBeDisabled();
    await held.answer({ kind: 'cancelled', created: incomplete });
    const alert = await focusedAlert();
    expect(alert).toHaveTextContent(
      'Stopped. Documents/networks holds only part of the repository (120 of 480 received).',
    );
    // The part that exists takes its name, which is no problem of this form.
    update({ takenNames: ['networks'] });
    expect(nameField()).toBeValid();
    await user.click(button('Finish clone'));
    expect(props.onRetry).toHaveBeenCalledWith(
      incomplete,
      undefined,
      expect.any(Function),
    );
    expect(props.onClone).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
  });

  it('can close and leave the part that was received', async () => {
    const { props, user } = setup({
      onClone: answers({ kind: 'cancelled', created: incomplete }),
    });
    await clone(user);
    await focusedAlert();
    await user.click(button('Close'));
    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(props.onRetry).not.toHaveBeenCalled();
  });

  it('takes a sign-in for the rest of the files', async () => {
    const onRetry = jest
      .fn<
        Promise<CloneOutcome>,
        Parameters<NonNullable<CloneDialogProps['onRetry']>>
      >()
      .mockResolvedValueOnce({ kind: 'sign-in' })
      .mockResolvedValueOnce({ kind: 'done' });
    const { user } = setup({
      onClone: answers({ kind: 'cancelled', created: incomplete }),
      onRetry,
    });
    await clone(user);
    await focusedAlert();
    await user.click(button('Finish clone'));
    await waitFor(() => expect(userField()).toHaveFocus());
    expect(urlField()).toBeDisabled();
    await user.type(userField(), 'ann');
    await user.type(accessField(), 'x{Enter}');
    expect(onRetry.mock.calls[1][1]).toMatchObject({
      origin: 'https://git.example.com',
      user: 'ann',
      password: 'x',
    });
  });

  it('stays open when the dialog before it finished late', async () => {
    const held = heldCall();
    const { props, user, update } = setup({ onClone: held.call });
    await clone(user);
    update({ open: false });
    update({ open: true });
    await held.answer({ kind: 'done' });
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('ignores an answer that arrives after the dialog closed', async () => {
    const held = heldCall();
    const { props, user, update } = setup({ onClone: held.call });
    await clone(user);
    update({ open: false });
    update({ open: true });
    await held.answer({ kind: 'failed', reason: 'unreachable' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(urlField()).toHaveValue('');
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe('Clone dialog, a step that failed after the clone', () => {
  it.each([
    ['settings' as const, 'writing the Git settings'],
    ['shortcut' as const, 'adding it to Recent projects'],
    ['opening' as const, 'opening it'],
  ])('names the step %s and retries only it', async (missing, step) => {
    const created = { ...complete, missing };
    const failed = (message: string): CloneOutcome => ({
      kind: 'failed',
      reason: 'other',
      message,
      created,
    });
    const onRetry = jest
      .fn<
        Promise<CloneOutcome>,
        Parameters<NonNullable<CloneDialogProps['onRetry']>>
      >()
      // The second failure does not say again what exists.
      .mockResolvedValueOnce({
        kind: 'failed',
        reason: 'other',
        message: 'Still full.',
      })
      .mockResolvedValueOnce({ kind: 'done' });
    const { props, user } = setup({
      onClone: answers(failed('The disk is full.')),
      onRetry,
    });
    await clone(user);
    const cloned = `Cloned to Documents/networks, but ${step} failed`;
    const alert = await focusedAlert();
    expect(alert).toHaveTextContent(`${cloned}: The disk is full.`);
    expect(screen.getAllByText(/The disk is full/)).toHaveLength(1);
    expect(urlField()).toBeDisabled();
    await user.click(button(`Retry ${step}`));
    expect(await focusedAlert()).toHaveTextContent(`${cloned}: Still full.`);
    await user.click(button(`Retry ${step}`));
    expect(onRetry).toHaveBeenCalledTimes(2);
    expect(onRetry.mock.calls[1][0]).toEqual(created);
    expect(props.onClone).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
  });
});

describe('Clone dialog, closing', () => {
  function Opener() {
    const [open, setOpen] = useState(false);
    const never = () => new Promise<CloneOutcome>(() => undefined);
    return (
      <ThemeProvider theme={createProductTheme('light')}>
        <button onClick={() => setOpen(true)}>Clone a repository</button>
        <CloneDialog
          open={open}
          host={{ kind: 'desktop' }}
          takenNames={[]}
          onClone={never}
          onRetry={never}
          onStop={() => undefined}
          onOpenGitAccount={() => undefined}
          onClose={() => setOpen(false)}
        />
      </ThemeProvider>
    );
  }

  it('closes on Escape, returns the focus and opens empty again', async () => {
    const user = userEvent.setup();
    render(<Opener />);
    await user.click(button('Clone a repository'));
    await enterUrl(user);
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button('Clone a repository')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(urlField()).toHaveValue('');
  });

  it('stays open after a click beside it', async () => {
    const { props, user } = setup();
    const container = document.querySelector('.MuiDialog-container');
    if (container) await user.click(container);
    expect(container).toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe('Clone dialog, what a host can leave out', () => {
  const onlyFolders = { kind: 'web' as const, canPickFolder: true };
  const noChoice = () => {
    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.queryByText(/In this browser only/)).toBeNull();
  };

  it('offers browser storage when the host says what it means', () => {
    setup();
    expect(place(/In this browser only/)).toHaveAccessibleName(
      /Kept only in this browser/,
    );
  });

  it('names the folder in one sentence without browser storage', async () => {
    const { props, user } = setup({ host: onlyFolders });
    noChoice();
    expect(
      screen.getByText(/You choose the folder after you press Clone/),
    ).toBeVisible();
    await clone(user);
    expect(requestOf(props, 0).place).toBe('folder');
  });

  it('cannot clone without a folder picker and browser storage', async () => {
    const { props, user } = setup({
      host: { kind: 'web', canPickFolder: false },
    });
    noChoice();
    expect(
      screen.getByText(/This browser cannot save to a folder/),
    ).toBeVisible();
    expect(button('Clone')).toBeDisabled();
    await clone(user);
    expect(props.onClone).not.toHaveBeenCalled();
  });

  it('keeps the picked folder in the sentence and can drop it', async () => {
    const onClone = answers(signInAsked, { kind: 'done' });
    const { user } = setup({ host: onlyFolders, onClone });
    await clone(user);
    const sentence = await screen.findByText('You chose Documents.');
    await user.click(button('Choose another folder'));
    expect(sentence).toHaveTextContent('You choose the folder');
    await waitFor(() => expect(sentence).toHaveFocus());
    await fill(user, userField(), 'ann');
    await fill(user, accessField(), marker);
    await user.click(button('Clone'));
    expect(requestOf({ onClone }, 1).usePickedFolder).toBe(false);
  });

  it('shows a failure of a place that is only a sentence as a message', async () => {
    const { user } = setup({
      host: onlyFolders,
      onClone: answers({
        kind: 'failed',
        reason: 'other',
        field: 'place',
        message: 'The folder could not be written.',
      }),
    });
    await clone(user);
    expect(await focusedAlert()).toHaveTextContent(
      'The folder could not be written.',
    );
  });

  it.each([
    ['offers', jest.fn(), 1],
    ['has no', undefined, 0],
  ])(
    '%s Cancel while it runs, as the host can stop or not',
    async (_name, onStop, shown) => {
      const held = heldCall();
      const { user } = setup({ onStop, onClone: held.call });
      await clone(user);
      expect(screen.queryAllByRole('button', { name: 'Cancel' })).toHaveLength(
        shown,
      );
      await held.answer({
        kind: 'failed',
        reason: 'other',
        message: 'The disk is full.',
      });
      expect(button('Cancel')).toBeEnabled();
    },
  );

  it.each([
    ['offers', jest.fn(), 1],
    ['has no', undefined, 0],
  ])(
    '%s way to the Git account settings, as the host has them or not',
    async (_name, onOpenGitAccount, shown) => {
      const { user } = setup({ onOpenGitAccount });
      await user.click(advanced());
      expect(
        screen.queryAllByRole('button', { name: 'Open Git account settings' }),
      ).toHaveLength(shown);
    },
  );

  it('offers to remember a sign-in when the host can keep one', async () => {
    const { user } = setup();
    await user.click(advanced());
    expect(remember()).toBeInTheDocument();
  });

  it('takes a sign-in for this clone only when the host cannot keep one', async () => {
    const { props, user } = setup({ offerRememberSignIn: undefined });
    await enterUrl(user);
    await user.click(advanced());
    expect(
      screen.queryByRole('checkbox', { name: 'Remember for this server' }),
    ).toBeNull();
    await fill(user, userField(), 'ann');
    await fill(user, accessField(), marker);
    await user.click(button('Clone'));
    expect(requestOf(props, 0).signIn).toMatchObject({
      user: 'ann',
      remember: false,
    });
  });
});

describe('Clone dialog, what a host takes away while it is open', () => {
  const bothPlaces = {
    kind: 'web' as const,
    canPickFolder: true,
    browserSentence: 'Kept only in this browser.',
  };
  const onlyFolders = { kind: 'web' as const, canPickFolder: true };

  async function rememberSignIn(user: User) {
    await user.click(advanced());
    await fill(user, userField(), 'ann');
    await fill(user, accessField(), marker);
    await user.click(remember());
  }

  it('does not ask to keep a sign-in once the host cannot keep one', async () => {
    const { props, user, update } = setup();
    await enterUrl(user);
    await rememberSignIn(user);
    update({ offerRememberSignIn: undefined });
    await user.click(button('Clone'));
    expect(requestOf(props, 0).signIn).toMatchObject({
      user: 'ann',
      password: marker,
      remember: false,
    });
  });

  it('asks again for the consent when the host offers it again', async () => {
    const { user, update } = setup();
    await enterUrl(user);
    await rememberSignIn(user);
    update({ offerRememberSignIn: undefined });
    update({ offerRememberSignIn: true });
    expect(remember()).not.toBeChecked();
    expect(userField()).toHaveValue('ann');
  });

  it('retries without the consent that the host can no longer keep', async () => {
    const onClone = answers({
      kind: 'failed',
      reason: 'other',
      message: 'The disk is full.',
      created: incomplete,
    });
    const { props, user, update } = setup({ onClone });
    await enterUrl(user);
    await rememberSignIn(user);
    await user.click(button('Clone'));
    await screen.findByRole('alert');
    update({ offerRememberSignIn: undefined });
    await user.click(button('Finish clone'));
    expect(jest.mocked(props.onRetry).mock.calls[0]).toEqual([
      incomplete,
      expect.objectContaining({ user: 'ann', remember: false }),
      expect.any(Function),
    ]);
  });

  it('clones to a folder once browser storage is gone', async () => {
    const { props, user, update } = setup();
    await enterUrl(user);
    await user.click(place(/In this browser only/));
    update({ host: onlyFolders });
    await user.click(button('Clone'));
    expect(requestOf(props, 0).place).toBe('folder');
  });

  it('keeps the folder chosen when browser storage returns', async () => {
    const { user, update } = setup();
    await user.click(place(/In this browser only/));
    update({ host: onlyFolders });
    update({ host: bothPlaces });
    expect(place(/In a folder on this computer/)).toBeChecked();
    expect(place(/In this browser only/)).not.toBeChecked();
  });

  it('does not reuse a folder for a place that it left', async () => {
    const onClone = answers(signInAsked, { kind: 'done' });
    const { user, update } = setup({ onClone });
    await enterUrl(user);
    await user.click(place(/In this browser only/));
    await user.click(button('Clone'));
    await screen.findByText('This server asks you to sign in.');
    update({ host: onlyFolders });
    await fill(user, userField(), 'ann');
    await fill(user, accessField(), marker);
    await user.click(button('Clone'));
    expect(requestOf({ onClone }, 1)).toMatchObject({
      place: 'folder',
      usePickedFolder: false,
    });
  });

  it('sends nothing while there is no place, and uses the one that returns', async () => {
    const onlyBrowser = { ...bothPlaces, canPickFolder: false };
    const { props, user, update } = setup({ host: onlyBrowser });
    await enterUrl(user);
    await user.tab();
    update({ host: { kind: 'web', canPickFolder: false } });
    expect(button('Clone')).toBeDisabled();
    // A form can be submitted without its button.
    fireEvent.submit(urlField());
    expect(props.onClone).not.toHaveBeenCalled();
    update({ host: onlyBrowser });
    expect(place(/In this browser only/)).toBeChecked();
    await user.click(button('Clone'));
    expect(requestOf(props, 0).place).toBe('browser');
  });

  it('forgets the picked folder once there is no place', async () => {
    const onClone = answers(signInAsked, { kind: 'done' });
    const { user, update } = setup({ onClone, host: onlyFolders });
    await enterUrl(user);
    await user.click(button('Clone'));
    await screen.findByText('This server asks you to sign in.');
    update({ host: { kind: 'web', canPickFolder: false } });
    update({ host: onlyFolders });
    await fill(user, userField(), 'ann');
    await fill(user, accessField(), marker);
    await user.click(button('Clone'));
    expect(requestOf({ onClone }, 1).usePickedFolder).toBe(false);
  });
});
