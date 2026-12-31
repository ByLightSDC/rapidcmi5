import '@testing-library/jest-dom';
import { useState } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createProductTheme } from '@rapid-cmi5/ui';
import { ThemeProvider } from '@mui/material/styles';
import {
  CreatedProject,
  NewProjectDialog,
  NewProjectDialogProps,
  NewProjectOutcome,
  NewProjectStep,
} from './NewProjectDialog';
import { NewProjectChecks } from './newProjectForm';

const checks: NewProjectChecks = {
  takenNames: ['Old course'],
  checkRemoteUrl: (url) =>
    /^https:\/\/[^/]/.test(url)
      ? { origin: new URL(url).origin }
      : { problem: 'Must start with https://' },
  branchProblem: () => undefined,
};

const partial: CreatedProject = {
  name: 'Course',
  place: 'Documents/course',
  missing: 'course',
  canOpen: true,
};

/** A create that the test answers when it wants to. */
function heldCall() {
  let answer: (outcome: NewProjectOutcome) => void = () => undefined;
  let step: (step: NewProjectStep) => void = () => undefined;
  const call = jest.fn(
    (_what: unknown, onStep: (step: NewProjectStep) => void) => {
      step = onStep;
      return new Promise<NewProjectOutcome>((resolve) => {
        answer = resolve;
      });
    },
  );
  return {
    call,
    step: (name: NewProjectStep) => act(() => step(name)),
    answer: (outcome: NewProjectOutcome) => act(async () => answer(outcome)),
  };
}

/** Waits for the message and for the focus on the button that goes on. */
async function failureAlert() {
  const alert = await screen.findByRole('alert');
  await waitFor(() =>
    expect(
      screen.getByRole('button', { name: /^(Try again|Finish)$/ }),
    ).toHaveFocus(),
  );
  return alert;
}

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
    applyAccept: false,
    // The user waits for this before the next action, and an error here ends
    // them. The check comes after its own timer, so that no case can end
    // between the check and the action.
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
  await user.paste(text);
}

function setup(changed: Partial<NewProjectDialogProps> = {}) {
  const props: NewProjectDialogProps = {
    open: true,
    host: {
      kind: 'web',
      canPickFolder: true,
      browserSentence: 'Kept only in this browser.',
    },
    checks,
    suggestedCourseId: 'https://course/0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69',
    onChoosePackage: jest.fn(),
    onCreate: jest.fn(async () => ({ kind: 'done' as const })),
    onRetry: jest.fn(async () => ({ kind: 'done' as const })),
    onOpenAsItIs: jest.fn(async () => ({ kind: 'done' as const })),
    onStop: jest.fn(),
    onOpenGitAccount: jest.fn(),
    offerRememberSignIn: true,
    onClose: jest.fn(),
    ...changed,
  };
  const theme = createProductTheme('light');
  const tree = (next: Partial<NewProjectDialogProps> = {}) => (
    <ThemeProvider theme={theme}>
      <NewProjectDialog {...props} {...next} />
    </ThemeProvider>
  );
  const view = render(tree());
  return {
    props,
    user: setupUser(),
    update: (next: Partial<NewProjectDialogProps>) => view.rerender(tree(next)),
  };
}

const field = (name: string | RegExp) => screen.getByRole('textbox', { name });
const nameField = () => field(/Project name/);
const button = (name: string) => screen.getByRole('button', { name });
const advanced = () => button('Advanced');
const accessField = () =>
  screen.getByLabelText(/Personal access token/, { selector: 'input' });
const remember = (name: string) => screen.getByRole('checkbox', { name });
const fileInput = () =>
  document.querySelector<HTMLInputElement>('input[type="file"]') ??
  document.createElement('input');

describe('New project dialog, what it asks', () => {
  it('shows both names and requires only the project name and place on the web', () => {
    setup();
    const course = field(/First course name/);
    expect(screen.getAllByRole('textbox')).toEqual([nameField(), course]);
    expect(course).not.toBeRequired();
    expect(course).toHaveAttribute('placeholder', 'Same as project name');
    expect(button('Create project')).toBeVisible();
    expect(nameField()).toBeRequired();
    expect(nameField()).toHaveFocus();
    expect(
      screen.getByRole('radio', { name: /In a folder on this computer/ }),
    ).toBeChecked();
    expect(advanced()).toHaveAttribute('aria-expanded', 'false');
  });

  it('closes from the title without submitting a project', async () => {
    const { props, user } = setup();
    await fill(user, nameField(), 'Networks');
    await user.click(button('Close'));
    expect(props.onCreate).not.toHaveBeenCalled();
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('creates with the name alone and closes', async () => {
    const { props, user } = setup();
    await fill(user, nameField(), ' My Cour');
    await user.keyboard('se {Enter}');
    expect(props.onCreate).toHaveBeenCalledTimes(1);
    expect(props.onCreate).toHaveBeenCalledWith(
      {
        name: 'my-course',
        place: 'folder',
        start: {
          kind: 'blank',
          courseId: 'https://course/0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69',
          lessonName: 'Lesson 1',
        },
        courseName: 'My Course',
        description: '',
        branch: 'main',
        author: undefined,
        remote: undefined,
      },
      expect.any(Function),
    );
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
  });

  it('shows the folder name that the project gets', async () => {
    const { user } = setup();
    await user.type(nameField(), 'Kurs Ä!');
    expect(nameField()).toHaveAccessibleDescription('Folder: kurs-a');
  });

  it('names the place on desktop instead of asking for it', async () => {
    const { props, user } = setup({ host: { kind: 'desktop' } });
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    await fill(user, nameField(), 'My Course');
    expect(
      screen.getByText('Saved in your RapidCMI5 folder as my-course.'),
    ).toBeVisible();
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].place).toBe('desktop');
  });

  it('offers only the browser without a folder picker', async () => {
    const { props, user } = setup({
      host: {
        kind: 'web',
        canPickFolder: false,
        browserSentence: 'Kept only in this browser.',
      },
    });
    expect(
      screen.getByRole('radio', { name: /In a folder on this computer/ }),
    ).toBeDisabled();
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    expect(jest.mocked(props.onCreate).mock.calls[0][0].place).toBe('browser');
  });
});

describe('New project dialog, errors', () => {
  it('names the problem of the name and focuses it', async () => {
    const { props, user } = setup();
    await user.click(button('Create project'));
    expect(nameField()).toHaveFocus();
    expect(nameField()).toBeInvalid();
    expect(nameField()).toHaveAccessibleDescription('Enter a project name.');
    await fill(user, nameField(), 'old COURSE');
    expect(nameField()).toHaveAccessibleDescription(
      'A project already has this name. Choose a different name. Folder: old-course',
    );
    await user.type(nameField(), '!{Enter}');
    expect(nameField()).toBeInvalid();
    expect(props.onCreate).not.toHaveBeenCalled();
  });

  it('opens Advanced for an error inside it and focuses the field', async () => {
    const { props, user } = setup();
    await fill(user, nameField(), 'My Course');
    await user.click(advanced());
    await user.clear(field(/Branch/));
    await user.click(advanced());
    expect(advanced()).toHaveAttribute('aria-expanded', 'false');
    await user.click(button('Create project'));
    expect(advanced()).toHaveAttribute('aria-expanded', 'true');
    expect(field(/Branch/)).toHaveFocus();
    expect(field(/Branch/)).toHaveAccessibleDescription('Enter a branch name.');
    expect(props.onCreate).not.toHaveBeenCalled();
  });

  it('shows a refusal from the host on its field until it changes', async () => {
    const { user } = setup({
      onCreate: async () => ({
        kind: 'failed',
        field: 'name',
        message: 'The folder my-course already exists.',
      }),
    });
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(nameField()).toHaveFocus());
    expect(nameField()).toHaveAccessibleDescription(
      'The folder my-course already exists. Folder: my-course',
    );
    await user.type(nameField(), ' 2');
    expect(nameField()).toBeValid();
  });

  it('shows a failure of the place on desktop, which has no such field', async () => {
    const { user } = setup({
      host: { kind: 'desktop' },
      onCreate: async () => ({
        kind: 'failed',
        field: 'place',
        message: 'The projects folder cannot be written.',
        leftAt: 'Documents/my-course',
      }),
    });
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    const alert = await failureAlert();
    expect(alert).toHaveTextContent('The projects folder cannot be written.');
    expect(alert).toHaveTextContent('left at Documents/my-course');
  });

  it('shows what is left beside a failure of the place on the web', async () => {
    const { user } = setup({
      onCreate: async () => ({
        kind: 'failed',
        field: 'place',
        message: 'The folder cannot be written.',
        leftAt: 'Documents/my-course',
      }),
    });
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    const place = await screen.findByRole('radiogroup', { name: /Where/ });
    await waitFor(() =>
      expect(place).toHaveAccessibleDescription(
        'The folder cannot be written.',
      ),
    );
    expect(
      screen.getByRole('radio', { name: /In a folder on this computer/ }),
    ).toHaveFocus();
    const left = 'Some files may be left at Documents/my-course.';
    expect(screen.getByRole('alert')).toHaveTextContent(left);
    expect(screen.getByRole('alert')).not.toHaveTextContent('cannot be');
    // The place stays in view while the author corrects the form.
    await user.type(nameField(), ' 2');
    expect(place).not.toHaveAccessibleDescription();
    expect(screen.getByRole('alert')).toHaveTextContent(left);
  });

  it('focuses the only place that can be chosen', async () => {
    const { user } = setup({
      host: {
        kind: 'web',
        canPickFolder: false,
        browserSentence: 'Kept only in this browser.',
      },
      onCreate: async () => ({
        kind: 'failed',
        field: 'place',
        message: 'This browser refused to store files.',
      }),
    });
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    await waitFor(() =>
      expect(
        screen.getByRole('radio', { name: /In this browser only/ }),
      ).toHaveFocus(),
    );
    expect(screen.getByRole('radiogroup', { name: /Where/ })).toBeInvalid();
  });

  it('focuses the chosen place and not the first one', async () => {
    const { user } = setup({
      onCreate: async () => ({
        kind: 'failed',
        field: 'place',
        message: 'This browser refused to store files.',
      }),
    });
    const browser = screen.getByRole('radio', { name: /In this browser only/ });
    await user.click(browser);
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(browser).toHaveFocus());
  });

  it('focuses a field of several lines', async () => {
    const { user } = setup();
    await fill(user, nameField(), 'My Course');
    await user.click(advanced());
    await user.click(field(/Description/));
    await user.paste('x'.repeat(2049));
    await user.click(advanced());
    await user.click(button('Create project'));
    expect(field(/Description/)).toHaveFocus();
    expect(field(/Description/)).toBeInvalid();
  });

  it('keeps the fields after a failure and tries again', async () => {
    const onCreate = jest
      .fn<Promise<NewProjectOutcome>, []>()
      .mockResolvedValueOnce({
        kind: 'failed',
        message: 'This browser is out of space.',
        leftAt: 'Documents/my-course',
      })
      .mockResolvedValueOnce({ kind: 'done' });
    const { props, user } = setup({ onCreate });
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    const alert = await failureAlert();
    expect(alert).toHaveTextContent('This browser is out of space.');
    expect(alert).toHaveTextContent('left at Documents/my-course');
    expect(nameField()).toHaveValue('My Course');
    expect(button('Try again')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onCreate).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(props.onClose).toHaveBeenCalled());
  });

  it('reports a create that broke without an answer', async () => {
    const { user } = setup({
      onCreate: async () => {
        throw new Error('lost');
      },
    });
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    expect(await failureAlert()).toHaveTextContent(
      'it is not known what was written',
    );
  });
});

describe('New project dialog, while it creates', () => {
  it('creates once, whatever mix of clicks and keys arrives', async () => {
    const held = heldCall();
    const { user } = setup({ onCreate: held.call });
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}{Enter}');
    await user.keyboard('{Enter}');
    act(() => button('Creating…').click());
    expect(held.call).toHaveBeenCalledTimes(1);
  });

  it('starts inside the event, as a folder picker needs', () => {
    const held = heldCall();
    setup({ onCreate: held.call });
    const form = nameField().closest('form');
    act(() => {
      const setValue = Object.getOwnPropertyDescriptor(
        HTMLInputElement.prototype,
        'value',
      )?.set;
      setValue?.call(nameField(), 'My Course');
      nameField().dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      form?.requestSubmit();
      expect(held.call).toHaveBeenCalledTimes(1);
    });
  });

  it('names the step, ignores Escape and locks the fields', async () => {
    const held = heldCall();
    const { props, user } = setup({ onCreate: held.call });
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    const status = screen.getByText('Creating…', { selector: 'p' });
    expect(status).toHaveFocus();
    held.step('course');
    jest.useFakeTimers();
    try {
      for (const elapsed of [300, 7700]) {
        act(() => {
          jest.advanceTimersByTime(elapsed);
        });
        const step = screen.getByRole('status');
        expect(step).toBeVisible();
        expect(step).toHaveTextContent('Creating… Writing the course.');
        expect(step.closest('[aria-busy="true"]')).toBeNull();
      }
    } finally {
      jest.useRealTimers();
    }
    expect(nameField()).toBeDisabled();
    await user.keyboard('{Escape}');
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('stops only after the running step and then returns to the form', async () => {
    const held = heldCall();
    const { props, user } = setup({ onCreate: held.call });
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    await user.click(button('Cancel'));
    expect(props.onStop).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/^Stopping/)).toBeVisible();
    expect(button('Cancel')).toBeDisabled();
    await held.answer({ kind: 'cancelled' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(nameField()).toHaveValue('My Course');
    expect(button('Create project')).toHaveFocus();
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('stays open when the dialog before it is created late', async () => {
    const held = heldCall();
    const { props, user, update } = setup({ onCreate: held.call });
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    update({ open: false });
    update({ open: true });
    await held.answer({ kind: 'done' });
    expect(props.onClose).not.toHaveBeenCalled();
  });

  it('ignores a failure that arrives after the dialog closed', async () => {
    const held = heldCall();
    const { props, user, update } = setup({ onCreate: held.call });
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    update({ open: false });
    update({ open: true });
    await held.answer({ kind: 'failed', message: 'Too late.' });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(nameField()).toHaveValue('');
    update({ open: false });
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe('New project dialog, a project created in part', () => {
  it('opens it once when two clicks arrive before the next render', async () => {
    const { props, user } = setup({
      onCreate: async () => ({ kind: 'cancelled', created: partial }),
      onOpenAsItIs: jest.fn(async () => ({ kind: 'done' as const })),
    });
    await fill(user, nameField(), 'Course');
    await user.keyboard('{Enter}');
    await failureAlert();
    const open = button('Open it as it is');
    await act(async () => {
      open.click();
      open.click();
    });
    expect(props.onOpenAsItIs).toHaveBeenCalledTimes(1);
  });

  it.each([
    [
      'course' as const,
      'The project folder was created at Documents/course, but its course could not be written.',
    ],
    [
      'staging' as const,
      'The project and its course were written to Documents/course, but the files were not staged in Git.',
    ],
    [
      'opening' as const,
      'The project was written to Documents/course, but it could not be opened.',
    ],
  ])('names the missing step %s and retries only it', async (missing, text) => {
    const created = { ...partial, missing };
    const { props, user } = setup({
      onCreate: jest.fn(async () => ({
        kind: 'failed' as const,
        message: 'The disk is full.',
        created,
      })),
    });
    await fill(user, nameField(), 'Course');
    await user.keyboard('{Enter}');
    const alert = await failureAlert();
    expect(alert).toHaveTextContent(text);
    expect(alert).toHaveTextContent('The disk is full.');
    expect(nameField()).toHaveValue('Course');
    expect(nameField()).toBeDisabled();
    await user.click(button('Try again'));
    expect(props.onRetry).toHaveBeenCalledWith(created, expect.any(Function));
    expect(props.onCreate).toHaveBeenCalledTimes(1);
  });

  it('keeps the known part when a retry fails without naming one', async () => {
    const { props, user } = setup({
      onCreate: async () => ({
        kind: 'failed',
        message: 'First.',
        created: partial,
      }),
      onRetry: jest.fn(async () => ({
        kind: 'failed' as const,
        message: 'Second.',
      })),
    });
    await fill(user, nameField(), 'Course');
    await user.keyboard('{Enter}');
    await failureAlert();
    await user.click(button('Try again'));
    expect(await screen.findByText('Second.')).toBeVisible();
    await failureAlert();
    await user.click(button('Try again'));
    expect(props.onRetry).toHaveBeenCalledTimes(2);
  });

  it('says what a stopped create left and offers to finish or open it', async () => {
    const { props, user } = setup({
      onCreate: async () => ({ kind: 'cancelled', created: partial }),
      onOpenAsItIs: jest.fn(async () => ({
        kind: 'failed' as const,
        message: 'It cannot be opened.',
      })),
    });
    await fill(user, nameField(), 'Course');
    await user.keyboard('{Enter}');
    expect(await failureAlert()).toHaveTextContent(
      'Stopped. Course at Documents/course holds the project folder without a complete course.',
    );
    expect(button('Finish')).toHaveFocus();
    await user.click(button('Open it as it is'));
    expect(props.onOpenAsItIs).toHaveBeenCalledWith(partial);
    expect(await screen.findByText('It cannot be opened.')).toBeVisible();
    await failureAlert();
    await user.click(button('Close'));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });
});

describe('New project dialog, a course package', () => {
  const zip = new File(['zip'], 'course.zip');

  async function choosePackage(
    changed: Partial<NewProjectDialogProps> = {},
    file = zip,
  ) {
    const view = setup(changed);
    await fill(view.user, nameField(), 'My Course');
    await view.user.click(advanced());
    await view.user.click(screen.getByRole('radio', { name: /package/ }));
    await view.user.upload(fileInput(), file);
    return view;
  }

  it('shows the archived course ID instead of the blank course fields', async () => {
    const { props, user, update } = await choosePackage();
    expect(props.onChoosePackage).toHaveBeenCalledWith(zip);
    expect(screen.getByText('Checking the package…')).toBeVisible();
    update({
      packageResult: {
        file: zip,
        kind: 'ready',
        archivedCourseId: 'https://old/7',
      },
    });
    expect(
      screen.getByText('Course ID in the package: https://old/7'),
    ).toBeVisible();
    expect(
      screen.queryByRole('textbox', { name: /Course ID/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('textbox', { name: /First lesson/ }),
    ).not.toBeInTheDocument();
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].start).toEqual({
      kind: 'package',
      file: zip,
      courseId: 'archived',
    });
  });

  it('does not create while the package is checked or after a refusal', async () => {
    const { props, user, update } = await choosePackage();
    await user.click(button('Create project'));
    expect(button('Choose another file')).toHaveFocus();
    update({
      packageResult: {
        file: zip,
        kind: 'refused',
        message: 'This ZIP has no RC5.yaml.',
      },
    });
    expect(screen.getByText('This ZIP has no RC5.yaml.')).toBeVisible();
    await user.click(button('Create project'));
    expect(props.onCreate).not.toHaveBeenCalled();
  });

  it('ignores the result of a file chosen earlier', async () => {
    const { user, update } = await choosePackage();
    await user.upload(fileInput(), new File(['zip'], 'second.zip'));
    update({
      packageResult: { file: zip, kind: 'refused', message: 'Old answer.' },
    });
    expect(screen.queryByText('Old answer.')).not.toBeInTheDocument();
    expect(screen.getByText('Checking the package…')).toBeVisible();
  });

  it('keeps the result of this file when a late one of another file arrives', async () => {
    const { props, user, update } = await choosePackage();
    const second = new File(['zip'], 'second.zip');
    await user.upload(fileInput(), second);
    update({
      packageResult: {
        file: second,
        kind: 'ready',
        archivedCourseId: 'https://second/2',
      },
    });
    update({
      packageResult: { file: zip, kind: 'refused', message: 'Old answer.' },
    });
    expect(screen.queryByText('Old answer.')).not.toBeInTheDocument();
    expect(
      screen.getByText('Course ID in the package: https://second/2'),
    ).toBeVisible();
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].start).toEqual({
      kind: 'package',
      file: second,
      courseId: 'archived',
    });
  });

  it('asks for a package on its group and focuses the button', async () => {
    const { user } = setup();
    await fill(user, nameField(), 'My Course');
    await user.click(advanced());
    await user.click(screen.getByRole('radio', { name: /package/ }));
    const group = screen.getByRole('group', { name: 'Course package' });
    expect(group).not.toHaveAccessibleDescription();
    await user.click(button('Create project'));
    expect(group).toHaveAccessibleDescription('Choose a course package.');
    expect(button('Choose a file')).toHaveFocus();
  });

  it('refuses another kind of file without checking it', async () => {
    const { props } = await choosePackage({}, new File(['x'], 'notes.txt'));
    expect(screen.getByText('Choose a .zip file.')).toBeVisible();
    expect(props.onChoosePackage).not.toHaveBeenCalled();
  });

  it('asks about a used course ID before anything is written', async () => {
    const { props, user, update } = await choosePackage();
    update({
      packageResult: {
        file: zip,
        kind: 'ready',
        archivedCourseId: 'https://old/7',
        existingCourse: 'Networks',
      },
    });
    await user.click(button('Create project'));
    const question = () =>
      screen.getByRole('dialog', { name: 'This course ID is already used' });
    expect(question()).toHaveTextContent('Networks');
    expect(props.onCreate).not.toHaveBeenCalled();
    await user.click(
      within(question()).getByRole('button', { name: 'Cancel' }),
    );
    expect(props.onCreate).not.toHaveBeenCalled();
    expect(nameField()).toHaveValue('My Course');

    await user.click(button('Create project'));
    await user.click(
      within(question()).getByRole('button', { name: 'Use a new course ID' }),
    );
    expect(props.onCreate).toHaveBeenCalledTimes(1);
    expect(jest.mocked(props.onCreate).mock.calls[0][0].start).toEqual({
      kind: 'package',
      file: zip,
      courseId: 'new',
    });
  });
});

describe('New project dialog, author and remote', () => {
  it('fills the author from the Git account and keeps it only when asked', async () => {
    const { props, user } = setup({
      gitAccount: { name: 'Ann', email: 'ann@example.com' },
    });
    await fill(user, nameField(), 'My Course');
    await user.click(advanced());
    expect(field(/Author name/)).toHaveValue('Ann');
    expect(
      screen.getByRole('checkbox', { name: 'Remember as my Git account' }),
    ).not.toBeChecked();
    await user.click(button('Open Git account settings'));
    expect(props.onOpenGitAccount).toHaveBeenCalledTimes(1);
    expect(nameField()).toHaveValue('My Course');
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].author).toEqual({
      name: 'Ann',
      email: 'ann@example.com',
      remember: false,
    });
  });

  it('suggests an empty name from the remote and keeps a typed one', async () => {
    const { user } = setup();
    await user.click(advanced());
    const url = field(/Remote URL/);
    // The last character is typed, because a name must not come from half a URL.
    await fill(user, url, 'https://example.com/team/networks.gi');
    await user.keyboard('t');
    await user.tab();
    expect(nameField()).toHaveValue('networks');
    await fill(user, url, '/other');
    await user.tab();
    expect(nameField()).toHaveValue('networks');
  });

  it('uses the suggested name when Enter leaves the URL', async () => {
    const { props, user } = setup();
    await user.click(advanced());
    await fill(
      user,
      field(/Remote URL/),
      'https://example.com/team/Networks.gi',
    );
    await user.keyboard('t{Enter}');
    expect(props.onCreate).toHaveBeenCalledTimes(1);
    expect(jest.mocked(props.onCreate).mock.calls[0][0]).toMatchObject({
      name: 'networks',
      courseName: 'Networks',
    });
  });

  it('keeps a typed name when Enter leaves the URL', async () => {
    const { props, user } = setup();
    await user.type(nameField(), 'Mine');
    await user.click(advanced());
    await fill(user, field(/Remote URL/), 'https://example.com/networks.git');
    await user.keyboard('{Enter}');
    expect(jest.mocked(props.onCreate).mock.calls[0][0].name).toBe('mine');
  });

  it('forgets the consent for a sign-in that became incomplete', async () => {
    const { props, user } = setup();
    await fill(user, nameField(), 'My Course');
    await user.click(advanced());
    const url = field(/Remote URL/);
    const access = accessField();
    await fill(user, url, 'https://one.example/a.git');
    await fill(user, field(/User name/), 'ann');
    await user.type(access, 'x');
    await user.click(remember('Remember for this server'));
    await user.clear(access);
    await user.clear(url);
    await fill(user, url, 'https://two.example/a.git');
    await user.type(access, 'y');
    expect(remember('Remember for this server')).not.toBeChecked();
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].remote?.signIn).toEqual(
      {
        origin: 'https://two.example',
        user: 'ann',
        password: 'y',
        remember: false,
      },
    );
  });

  it('forgets the consent for an author that became incomplete', async () => {
    const { props, user } = setup({
      gitAccount: { name: 'Ann', email: 'ann@example.com' },
    });
    await fill(user, nameField(), 'My Course');
    await user.click(advanced());
    const email = field(/Author email/);
    await user.click(remember('Remember as my Git account'));
    await user.clear(email);
    await fill(user, email, 'other@example.com');
    expect(remember('Remember as my Git account')).not.toBeChecked();
    await user.clear(email);
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].author).toEqual({
      name: 'Ann',
      email: '',
      remember: false,
    });
  });

  describe('while the sign-in changes', () => {
    const ann = { name: 'Ann', email: 'ann@example.com' };
    const renewed = { name: 'Ann Married', email: 'married@example.com' };
    const nobody = { name: '', email: '' };
    const show = async () => {
      const dialog = setup({ gitAccount: ann, requireCommitAuthor: true });
      await fill(dialog.user, nameField(), 'My Course');
      await dialog.user.click(advanced());
      const type = async (name: RegExp, text: string) => {
        await dialog.user.clear(field(name));
        await fill(dialog.user, field(name), text);
      };
      const sent = async () => {
        await dialog.user.click(button('Create project'));
        return jest.mocked(dialog.props.onCreate).mock.calls[0][0].author;
      };
      return { ...dialog, type, sent };
    };

    it('creates with the author of the renewed sign-in', async () => {
      const { update, sent } = await show();
      update({ gitAccount: renewed });
      expect(await sent()).toEqual({ ...renewed, remember: false });
      expect(nameField()).toHaveValue('My Course');
    });

    it('asks for an author after the sign-in ended', async () => {
      const { update, user, props } = await show();
      update({ gitAccount: nobody });
      await user.click(button('Create project'));
      expect(field(/Author name/)).toHaveAccessibleDescription(
        'Enter your name.',
      );
      expect(field(/Author email/)).toHaveValue('');
      expect(props.onCreate).not.toHaveBeenCalled();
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
      await user.click(remember('Remember as my Git account'));
      update({ gitAccount: renewed });
      expect(remember('Remember as my Git account')).not.toBeChecked();
      await type(/Author name/, 'Pen Name');
      await type(/Author email/, 'pen@example.com');
      await user.click(remember('Remember as my Git account'));
      update({ gitAccount: ann });
      expect(await sent()).toEqual({
        name: 'Pen Name',
        email: 'pen@example.com',
        remember: true,
      });
    });
  });

  it('clears the access token when the server changes', async () => {
    const { user } = setup();
    await user.click(advanced());
    const url = field(/Remote URL/);
    const access = accessField();
    await fill(user, url, 'https://one.example/a.git');
    const userName = field(/User name/);
    // Two typed characters show that the field keeps the focus while typing.
    await user.type(userName, 'an');
    expect(userName).toHaveValue('an');
    await user.type(access, 'x');
    await user.click(
      screen.getByRole('checkbox', { name: 'Remember for this server' }),
    );
    await fill(user, url, '/b');
    expect(access).toHaveValue('x');
    await user.clear(url);
    await fill(user, url, 'https://two.example/a.gi');
    // The message and the empty field also stay while the URL changes further.
    await user.keyboard('t');
    expect(access).toHaveValue('');
    expect(access).toHaveAccessibleDescription(
      'Cleared because the server changed. Enter the one for this server.',
    );
    expect(
      screen.getByRole('checkbox', { name: 'Remember for this server' }),
    ).not.toBeChecked();
  });
});

describe('New project dialog, closing', () => {
  function Opener() {
    const [open, setOpen] = useState(false);
    const never = () => new Promise<NewProjectOutcome>(() => undefined);
    return (
      <ThemeProvider theme={createProductTheme('light')}>
        <button onClick={() => setOpen(true)}>New project</button>
        <NewProjectDialog
          open={open}
          host={{ kind: 'desktop' }}
          checks={checks}
          suggestedCourseId="https://course/0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69"
          onChoosePackage={() => undefined}
          onCreate={never}
          onRetry={never}
          onOpenAsItIs={never}
          onStop={() => undefined}
          onOpenGitAccount={() => undefined}
          onClose={() => setOpen(false)}
        />
      </ThemeProvider>
    );
  }

  it('closes on Escape, returns the focus and opens empty again', async () => {
    const user = setupUser();
    render(<Opener />);
    await user.click(button('New project'));
    await user.type(nameField(), 'My Course{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(button('New project')).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(nameField()).toHaveValue('');
  });

  it('stays open after a click beside it', async () => {
    const { props, user } = setup();
    const container = document.querySelector('.MuiDialog-container');
    if (container) await user.click(container);
    expect(container).toBeInTheDocument();
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe('New project dialog, what a host can leave out', () => {
  const onlyFolders = { kind: 'web' as const, canPickFolder: true };
  const browserChoice = () =>
    screen.queryByRole('radio', { name: /In this browser only/ });
  const folderSentence =
    'You choose the folder after you press Create project. The browser asks for permission again in a new session.';

  it('offers browser storage when the host says what it means', () => {
    setup();
    expect(browserChoice()).toHaveAccessibleName(/Kept only in this browser/);
  });

  it('names the folder in one sentence without browser storage', async () => {
    const { props, user } = setup({ host: onlyFolders });
    expect(screen.queryByRole('radio', { name: /folder/ })).toBeNull();
    expect(browserChoice()).toBeNull();
    expect(screen.getByText(folderSentence)).toBeVisible();
    await fill(user, nameField(), 'My Course');
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].place).toBe('folder');
  });

  it('cannot create without a folder picker and browser storage', async () => {
    const { props, user } = setup({
      host: { kind: 'web', canPickFolder: false },
    });
    expect(
      screen.getByText(/This browser cannot save to a folder/),
    ).toBeVisible();
    expect(button('Create project')).toBeDisabled();
    await fill(user, nameField(), 'My Course');
    await user.keyboard('{Enter}');
    expect(props.onCreate).not.toHaveBeenCalled();
  });

  it('shows a failure of a place that is only a sentence as a message', async () => {
    const { user } = setup({
      host: onlyFolders,
      onCreate: jest.fn(async () => ({
        kind: 'failed' as const,
        field: 'place' as const,
        message: 'The folder could not be written.',
      })),
    });
    await fill(user, nameField(), 'My Course');
    await user.click(button('Create project'));
    expect(await failureAlert()).toHaveTextContent(
      'The folder could not be written.',
    );
  });

  it('offers a course package when the host can check one', async () => {
    const { user } = setup();
    await user.click(advanced());
    expect(
      screen.getByRole('radiogroup', { name: 'Start from' }),
    ).toBeVisible();
  });

  it('starts blank when the host cannot check a package', async () => {
    const { props, user } = setup({ onChoosePackage: undefined });
    await user.click(advanced());
    expect(screen.queryByRole('radiogroup', { name: 'Start from' })).toBeNull();
    expect(screen.queryByRole('group', { name: 'Course package' })).toBeNull();
    await fill(user, nameField(), 'My Course');
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].start.kind).toBe(
      'blank',
    );
  });

  it.each([
    ['offers', jest.fn(), 1],
    ['has no', undefined, 0],
  ])(
    '%s Cancel while it runs, as the host can stop or not',
    async (_name, onStop, shown) => {
      const held = heldCall();
      const { user } = setup({ onStop, onCreate: held.call });
      await fill(user, nameField(), 'My Course');
      await user.click(button('Create project'));
      expect(screen.queryAllByRole('button', { name: 'Cancel' })).toHaveLength(
        shown,
      );
      await held.answer({ kind: 'failed', message: 'The disk is full.' });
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

  it('asks for a sign-in when the host can keep one', async () => {
    const { user } = setup();
    await user.click(advanced());
    expect(field(/User name/)).toBeVisible();
    expect(accessField()).toBeVisible();
    expect(remember('Remember for this server')).toBeInTheDocument();
  });

  it('asks for no sign-in when the host cannot keep one', async () => {
    const { props, user } = setup({ offerRememberSignIn: undefined });
    await user.click(advanced());
    expect(screen.queryByRole('textbox', { name: /User name/ })).toBeNull();
    expect(screen.queryByLabelText(/Personal access token/)).toBeNull();
    expect(
      screen.queryByRole('checkbox', { name: 'Remember for this server' }),
    ).toBeNull();
    await fill(user, nameField(), 'My Course');
    await fill(user, field(/Remote URL/), 'https://example.com/course.git');
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].remote).toEqual({
      url: 'https://example.com/course.git',
      signIn: undefined,
    });
  });

  it('shows a failure of a sign-in it did not ask for as a message', async () => {
    const { user } = setup({
      offerRememberSignIn: undefined,
      onCreate: jest.fn(async () => ({
        kind: 'failed' as const,
        field: 'remotePassword' as const,
        message: 'The sign-in could not be kept.',
      })),
    });
    await fill(user, nameField(), 'My Course');
    await user.click(button('Create project'));
    expect(await failureAlert()).toHaveTextContent(
      'The sign-in could not be kept.',
    );
  });

  it('keeps author fields in place when the Git account is saved', async () => {
    const ann = { name: 'Ann', email: 'ann@example.com' };
    const { update, user } = setup({ requireCommitAuthor: true });
    const name = field(/Author name/);
    await user.click(name);
    update({ gitAccount: ann });
    expect(name).toHaveFocus();
    expect(name).toHaveValue(ann.name);
    expect(field(/Author email/)).toHaveValue(ann.email);
    expect(advanced()).toHaveAttribute('aria-expanded', 'false');
  });

  it('requires a commit author while the host asks for one', async () => {
    const { props, user } = setup({ requireCommitAuthor: true });
    expect(
      screen.getByText(
        /A project is a folder that holds your courses and their files.*blank slide.*Type or paste/,
      ),
    ).toBeVisible();
    expect(advanced()).toHaveAttribute('aria-expanded', 'false');
    expect(field(/Author name/)).toBeVisible();
    expect(field(/Author email/)).toBeVisible();
    await fill(user, nameField(), 'My Course');
    await user.click(button('Create project'));
    expect(advanced()).toHaveAttribute('aria-expanded', 'false');
    expect(field(/Author name/)).toBeRequired();
    expect(field(/Author name/)).toHaveAccessibleDescription(
      'Enter your name.',
    );
    expect(field(/Author email/)).toHaveAccessibleDescription(
      'Enter your email.',
    );
    await waitFor(() => expect(field(/Author name/)).toHaveFocus());
    expect(
      screen.getByText('Git keeps a name and an email with every commit.'),
    ).toBeVisible();
    await fill(user, field(/Author name/), 'Ann');
    await fill(user, field(/Author email/), 'ann');
    await user.click(button('Create project'));
    expect(field(/Author email/)).toHaveAccessibleDescription(
      'Enter an email address such as name@example.com.',
    );
    expect(props.onCreate).not.toHaveBeenCalled();
    await fill(user, field(/Author email/), '@example.com');
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].author).toEqual({
      name: 'Ann',
      email: 'ann@example.com',
      remember: false,
    });
  });

  it('keeps the commit author optional while the host does not ask', async () => {
    const { props, user } = setup();
    await user.click(advanced());
    expect(field(/Author name/)).not.toBeRequired();
    expect(field(/Author email/)).not.toBeRequired();
    await fill(user, nameField(), 'My Course');
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].author).toBeUndefined();
  });
});

describe('New project dialog, what a host takes away while it is open', () => {
  const zip = new File(['zip'], 'course.zip');
  const remoteUrl = 'https://example.com/course.git';
  const ready = {
    file: zip,
    kind: 'ready' as const,
    archivedCourseId: 'https://old/7',
    existingCourse: 'Networks',
  };
  const question = () =>
    screen.queryByRole('dialog', { name: 'This course ID is already used' });

  async function enterRemote(user: ReturnType<typeof setupUser>) {
    await fill(user, nameField(), 'My Course');
    await user.click(advanced());
    await fill(user, field(/Remote URL/), remoteUrl);
  }

  async function choosePackage(view: ReturnType<typeof setup>) {
    await view.user.click(screen.getByRole('radio', { name: /package/ }));
    await view.user.upload(fileInput(), zip);
  }

  it('sends no sign-in once the host cannot keep one', async () => {
    const { props, user, update } = setup();
    await enterRemote(user);
    await fill(user, field(/User name/), 'ann');
    await fill(user, accessField(), 'zz-marker');
    await user.click(remember('Remember for this server'));
    update({ offerRememberSignIn: undefined });
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].remote).toEqual({
      url: remoteUrl,
      signIn: undefined,
    });
  });

  it('is not blocked by half a sign-in that it no longer shows', async () => {
    const { props, user, update } = setup();
    await enterRemote(user);
    await fill(user, field(/User name/), 'ann');
    update({ offerRememberSignIn: undefined });
    await user.click(button('Create project'));
    expect(props.onCreate).toHaveBeenCalledTimes(1);
  });

  it('starts with an empty sign-in when the host offers it again', async () => {
    const { user, update } = setup();
    await enterRemote(user);
    await fill(user, field(/User name/), 'ann');
    await fill(user, accessField(), 'zz-marker');
    await user.click(remember('Remember for this server'));
    update({ offerRememberSignIn: undefined });
    update({ offerRememberSignIn: true });
    expect(field(/User name/)).toHaveValue('');
    expect(accessField()).toHaveValue('');
    expect(remember('Remember for this server')).not.toBeChecked();
  });

  it('creates a blank course once the host cannot check a package', async () => {
    const view = setup();
    const { props, user, update } = view;
    await fill(user, nameField(), 'My Course');
    await user.click(advanced());
    await user.clear(field(/First lesson/));
    await choosePackage(view);
    update({ onChoosePackage: undefined });
    // The blank fields show again, so they are checked again.
    await user.click(button('Create project'));
    expect(field(/First lesson/)).toHaveAccessibleDescription(
      'Enter a lesson name.',
    );
    await fill(user, field(/First lesson/), 'Start');
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].start).toEqual({
      kind: 'blank',
      courseId: 'https://course/0b5c1f8e-4a9e-4a57-9a7e-2f1d3c4b5a69',
      lessonName: 'Start',
    });
  });

  it('drops the package and its question, also when support returns', async () => {
    const view = setup();
    const { props, user, update } = view;
    await fill(user, nameField(), 'My Course');
    await user.click(advanced());
    await choosePackage(view);
    update({ packageResult: ready });
    await user.click(button('Create project'));
    expect(question()).toBeInTheDocument();
    update({ packageResult: ready, onChoosePackage: undefined });
    expect(question()).not.toBeInTheDocument();
    update({ packageResult: ready, onChoosePackage: jest.fn() });
    expect(question()).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Blank course' })).toBeChecked();
    await user.click(screen.getByRole('radio', { name: /package/ }));
    expect(button('Choose a file')).toBeInTheDocument();
    expect(screen.queryByText(/Course ID in the package/)).toBeNull();
    await user.click(button('Create project'));
    expect(props.onCreate).not.toHaveBeenCalled();
  });

  const bothPlaces = {
    kind: 'web' as const,
    canPickFolder: true,
    browserSentence: 'Kept only in this browser.',
  };
  const inBrowser = () =>
    screen.getByRole('radio', { name: /In this browser only/ });
  const inFolder = () =>
    screen.getByRole('radio', { name: /In a folder on this computer/ });

  it('creates in a folder once browser storage is gone', async () => {
    const { props, user, update } = setup();
    await fill(user, nameField(), 'My Course');
    await user.click(inBrowser());
    update({ host: { kind: 'web', canPickFolder: true } });
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].place).toBe('folder');
  });

  it('keeps the folder chosen when browser storage returns', async () => {
    const { user, update } = setup();
    await user.click(inBrowser());
    update({ host: { kind: 'web', canPickFolder: true } });
    update({ host: bothPlaces });
    expect(inFolder()).toBeChecked();
    expect(inBrowser()).not.toBeChecked();
  });

  it('sends nothing while there is no place, and uses the one that returns', async () => {
    const onlyBrowser = { ...bothPlaces, canPickFolder: false };
    const { props, user, update } = setup({ host: onlyBrowser });
    await fill(user, nameField(), 'My Course');
    update({ host: { kind: 'web', canPickFolder: false } });
    expect(button('Create project')).toBeDisabled();
    // A form can be submitted without its button.
    fireEvent.submit(nameField());
    expect(props.onCreate).not.toHaveBeenCalled();
    update({ host: onlyBrowser });
    expect(inBrowser()).toBeChecked();
    await user.click(button('Create project'));
    expect(jest.mocked(props.onCreate).mock.calls[0][0].place).toBe('browser');
  });

  it('drops the course ID question once there is no place', async () => {
    const view = setup({ host: { ...bothPlaces, canPickFolder: false } });
    const { props, user, update } = view;
    await fill(user, nameField(), 'My Course');
    await user.click(advanced());
    await choosePackage(view);
    update({ packageResult: ready });
    await user.click(button('Create project'));
    const answer = button('Use a new course ID');
    update({
      packageResult: ready,
      host: { kind: 'web', canPickFolder: false },
    });
    fireEvent.click(answer);
    expect(props.onCreate).not.toHaveBeenCalled();
    expect(question()).not.toBeInTheDocument();
  });
});
