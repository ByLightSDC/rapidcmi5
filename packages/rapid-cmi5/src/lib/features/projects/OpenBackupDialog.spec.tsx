import { useState } from 'react';
import '@testing-library/jest-dom';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { ProductThemeProvider } from '@rapid-cmi5/ui';
import { OPEN_BACKUP_LIMITS } from './archiveChecks';
import {
  OpenBackupDialog,
  OpenBackupDialogProps,
  RestoreOutcome,
} from './OpenBackupDialog';
import { installNodeFiles } from './test/nodeFiles';
import {
  courseFiles,
  courseYaml,
  craftBackup,
  craftPackage,
  craftZip,
  historyFiles,
} from './test/zipFixtures';

installNodeFiles();

const done: RestoreOutcome = {
  kind: 'done',
  sameCourseIds: [],
  notChecked: [],
};

function Opener(props: OpenBackupDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <ProductThemeProvider preference="light">
      <button onClick={() => setIsOpen(true)}>Open backup…</button>
      {isOpen && (
        <OpenBackupDialog
          {...props}
          onClose={() => {
            props.onClose();
            setIsOpen(false);
          }}
        />
      )}
    </ProductThemeProvider>
  );
}

function open(changes: Partial<OpenBackupDialogProps> = {}) {
  const props: jest.Mocked<OpenBackupDialogProps> = {
    host: { kind: 'web', canPickFolder: true },
    loadTakenNames: jest.fn(async () => []),
    freeBrowserSpace: jest.fn(async () => 1_000_000_000),
    onRestore: jest.fn(async () => done),
    onFinish: jest.fn(async () => done),
    onStop: jest.fn(),
    onClose: jest.fn(),
    ...changes,
  } as jest.Mocked<OpenBackupDialogProps>;
  render(<Opener {...props} />);
  const opener = screen.getByRole('button', { name: 'Open backup…' });
  opener.focus();
  fireEvent.click(opener);
  return props;
}

const dialog = () => screen.getByRole('dialog');
const button = (name: string) => within(dialog()).getByRole('button', { name });
const nameField = () =>
  within(dialog()).findByRole('textbox', { name: /Project name/ });

/** Clicks a button and waits for what the click starts. */
const press = (name: string) => act(async () => button(name).click());

function choose(file: File) {
  fireEvent.change(screen.getByTestId('open-backup-file'), {
    target: { files: [file] },
  });
}

async function chooseAndRestore(file: File) {
  choose(file);
  await nameField();
  await press('Restore');
}

/** A promise that the test settles when it wants to. */
function deferred<T>() {
  let settle: (value: T) => void = () => undefined;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

describe('a file that is refused', () => {
  const cases: [string, () => File | Promise<File>, RegExp][] = [
    ['another file', () => craftZip([{ name: 'a.md' }]), /Choose a RapidCMI5/],
    [
      'a backup of a newer version',
      () => craftBackup(courseFiles, { manifest: { formatVersion: 2 } }),
      /This backup was made by a newer version of RapidCMI5\. Update RapidCMI5, then open it again\. No project was created\.$/,
    ],
    ['a course package', craftPackage, /This is a course package\. To edit it/],
    [
      'a malformed description',
      () => craftBackup(courseFiles, { manifestText: '{' }),
      /description can't be read/,
    ],
    [
      'unsafe names',
      () =>
        craftBackup(courseFiles, { extraEntries: [{ name: '../../a.md' }] }),
      /can't use safely.*Found at: \.\.\/\.\.\/a\.md/,
    ],
    [
      'a missing course',
      () => craftBackup(courseFiles, { leaveOut: ['network/RC5.yaml'] }),
      /incomplete or damaged/,
    ],
    [
      'a course that points outside',
      () =>
        craftBackup({ 'a/RC5.yaml': courseYaml({ filepath: '../../b.md' }) }),
      /points to files outside the project/,
    ],
  ];

  it.each(cases)(
    'says why for %s, creates nothing and offers another file',
    async (_, craft, message) => {
      const props = open();
      choose(await craft());

      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(message);
      expect(alert).toHaveTextContent('No project was created.');
      expect(dialog()).toHaveAccessibleName("Couldn't open backup");
      expect(screen.getByTestId('file-name')).toHaveTextContent(/\.zip$/);
      expect(button('Choose another file')).toHaveFocus();
      expect(button('Restore')).toBeDisabled();
      expect(props.onRestore).not.toHaveBeenCalled();
      expect(props.loadTakenNames).not.toHaveBeenCalled();
    },
  );

  it('is refused for its size before any of it is read', async () => {
    open();
    const file = await craftBackup();
    Object.defineProperty(file, 'size', {
      value: OPEN_BACKUP_LIMITS.bytes + 1,
    });
    const slice = jest.spyOn(file, 'slice');
    choose(file);

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This backup is larger than 500 MB.',
    );
    expect(slice).not.toHaveBeenCalled();
  });

  it('says so when the file itself cannot be read', async () => {
    open();
    const file = await craftBackup();
    jest.spyOn(file, 'slice').mockReturnValue(
      Object.assign(new Blob([]), {
        arrayBuffer: () => Promise.reject(new Error('NotReadableError')),
      }),
    );
    choose(file);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "couldn't read this file",
    );
  });

  it('can be replaced by a good one in the same dialog', async () => {
    const props = open();
    choose(craftPackage());
    await screen.findByRole('alert');
    await chooseAndRestore(await craftBackup());
    await waitFor(() => expect(props.onRestore).toHaveBeenCalledTimes(1));
  });
});

describe('the new project', () => {
  it('is restored under the name of the backup when that is free', async () => {
    const props = open();
    const file = await craftBackup({ ...courseFiles, ...historyFiles });
    await chooseAndRestore(file);

    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
    expect(props.onRestore).toHaveBeenCalledWith(
      { file, name: 'network-essentials', place: 'folder', firstCommit: false },
      expect.any(Function),
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open backup…' })).toHaveFocus();
  });

  it.each([
    ['is taken', ['network-essentials'], 'network-essentials-imported'],
    [
      'is taken in another spelling',
      ['NETWORK essentials!'],
      'network-essentials-imported',
    ],
    [
      'and its first copy are taken',
      ['network-essentials', 'Network essentials (imported)'],
      'network-essentials-imported-2',
    ],
    [
      'and two copies are taken',
      [
        'network-essentials',
        'network-essentials-imported',
        'network-essentials-imported-2',
      ],
      'network-essentials-imported-3',
    ],
  ])('gets a free name when the name %s', async (_, taken, free) => {
    const props = open({ loadTakenNames: async () => taken });
    await chooseAndRestore(await craftBackup());
    expect(props.onRestore).toHaveBeenCalledWith(
      expect.objectContaining({ name: free }),
      expect.any(Function),
    );
  });

  it('refuses a taken name and accepts another one', async () => {
    const taken = ['network-essentials'];
    const props = open({ loadTakenNames: async () => taken });
    choose(await craftBackup());

    const field = await nameField();
    expect(field).toHaveValue('network-essentials-imported');
    expect(field).toHaveAccessibleDescription(
      'Folder: network-essentials-imported',
    );

    fireEvent.change(field, { target: { value: 'NETWORK Essentials' } });
    const collision =
      'A project already has this name. Choose a different name. Folder: network-essentials';
    expect(field).toHaveAccessibleDescription(collision);
    expect(field).toBeInvalid();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(props.onRestore).not.toHaveBeenCalled();
    await press('Restore');
    expect(field).toHaveFocus();
    expect(field).toHaveAccessibleDescription(collision);
    expect(props.onRestore).not.toHaveBeenCalled();

    fireEvent.change(field, { target: { value: ' Second copy! ' } });
    expect(field).toHaveAccessibleDescription('Folder: second-copy');
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() =>
      expect(props.onRestore).toHaveBeenCalledWith(
        expect.objectContaining({ name: 'second-copy' }),
        expect.any(Function),
      ),
    );
  });

  it('shows no folder while the name is empty', async () => {
    open();
    choose(await craftBackup());
    const field = await nameField();
    fireEvent.change(field, { target: { value: ' ' } });
    expect(field).toHaveAccessibleDescription('Enter a project name.');
  });

  it('keeps room for the suffix after a long name', async () => {
    const projectName = 'n'.repeat(100);
    open({ loadTakenNames: async () => [projectName] });
    choose(await craftBackup(courseFiles, { manifest: { projectName } }));
    expect(await nameField()).toHaveValue(`${'n'.repeat(91)}-imported`);
  });

  it('cuts a name that is longer than a project name can be', async () => {
    const manifest = { projectName: 'n'.repeat(255) };
    open();
    choose(await craftBackup(courseFiles, { manifest }));
    const field = await nameField();
    expect(field).toHaveValue('n'.repeat(100));
    expect(field).toBeValid();
  });

  it('never takes a failed list of projects for an empty one', async () => {
    const loadTakenNames = jest
      .fn<Promise<string[]>, []>()
      .mockRejectedValueOnce(new Error('denied'))
      .mockResolvedValue(['network-essentials']);
    open({ loadTakenNames });
    choose(await craftBackup());

    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Can't check the project names in the folder you choose. No project was created.",
    );
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(button('Restore')).toBeDisabled();

    await press('Try again');
    expect(await nameField()).toHaveValue('network-essentials-imported');
  });

  it('ignores the names of a place that was left', async () => {
    const folder = deferred<string[]>();
    open({
      loadTakenNames: (place) =>
        place === 'folder'
          ? folder.promise
          : Promise.resolve(['network-essentials']),
    });
    choose(await craftBackup());
    fireEvent.click(await screen.findByLabelText('In this browser only'));
    expect(await nameField()).toHaveValue('network-essentials-imported');
    await act(async () => folder.settle([]));
    expect(await nameField()).toHaveValue('network-essentials-imported');
  });

  it('makes a first commit only when the author asks for it', async () => {
    const props = open({ host: { kind: 'desktop' } });
    choose(await craftBackup());
    await nameField();
    const choice = screen.getByRole('checkbox', {
      name: 'Create a first commit with these files',
    });
    expect(choice).not.toBeChecked();
    fireEvent.click(choice);
    await press('Restore');
    await waitFor(() =>
      expect(props.onRestore).toHaveBeenCalledWith(
        expect.objectContaining({ place: 'desktop', firstCommit: true }),
        expect.any(Function),
      ),
    );
  });

  it.each([true, false])(
    'is refused when the browser has too little room (folder picker: %s)',
    async (canPickFolder) => {
      const props = open({
        host: { kind: 'web', canPickFolder },
        freeBrowserSpace: async () => 199,
      });
      choose(await craftBackup());
      await nameField();
      if (canPickFolder) {
        fireEvent.click(screen.getByLabelText('In this browser only'));
        await nameField();
      }
      await press('Restore');

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /^This backup needs 0\.3 KB; this browser has 0\.1 KB left\. No project was created\.$/,
      );
      expect(dialog()).toHaveAccessibleName("Couldn't open backup");
      expect(screen.getByTestId('file-name')).toHaveTextContent('backup.zip');
      expect(button('Choose another file')).toHaveFocus();
      expect(props.onRestore).not.toHaveBeenCalled();
    },
  );

  it('can go to a folder when the browser has too little room', async () => {
    const props = open({ freeBrowserSpace: async () => 199 });
    choose(await craftBackup());
    await nameField();
    fireEvent.click(screen.getByLabelText('In this browser only'));
    const field = await nameField();
    fireEvent.change(field, { target: { value: 'My copy' } });
    await press('Restore');
    await screen.findByRole('alert');

    fireEvent.click(screen.getByLabelText('In a folder on this computer'));
    expect(await nameField()).toHaveValue('My copy');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(dialog()).toHaveAccessibleName('Open backup');
    await press('Restore');
    expect(props.onRestore).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'my-copy', place: 'folder' }),
      expect.any(Function),
    );
  });
});

describe('a running restore', () => {
  it('never starts when it was stopped during the check of the free space', async () => {
    const space = deferred<number>();
    const props = open({
      host: { kind: 'web', canPickFolder: false },
      freeBrowserSpace: () => space.promise,
    });
    await chooseAndRestore(await craftBackup());
    await press('Cancel');
    await act(async () => space.settle(1_000_000_000));
    expect(props.onRestore).not.toHaveBeenCalled();
    expect(await nameField()).toHaveFocus();
    expect(button('Restore')).toBeEnabled();
  });

  it('goes on when the browser cannot say how much space is free', async () => {
    const props = open({
      host: { kind: 'web', canPickFolder: false },
      freeBrowserSpace: () => Promise.reject(new Error('unsupported')),
    });
    await chooseAndRestore(await craftBackup());
    expect(props.onRestore).toHaveBeenCalledTimes(1);
  });

  it('runs once for a double click and Enter, and cannot be closed by Escape', async () => {
    const outcome = deferred<RestoreOutcome>();
    const props = open({ onRestore: jest.fn(() => outcome.promise) });
    choose(await craftBackup());
    const field = await nameField();
    act(() => {
      button('Restore').click();
      button('Restore').click();
    });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(props.onRestore).toHaveBeenCalledTimes(1);
    expect(button('Restore')).toBeDisabled();

    act(() => jest.mocked(props.onRestore).mock.calls[0][1]('extracting'));
    const status = screen.getByText('Extracting…');
    expect(status.closest('[role="status"]')).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    fireEvent.keyDown(status, { key: 'Escape' });
    expect(props.onClose).not.toHaveBeenCalled();

    await act(async () => outcome.settle(done));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('reports what a stopped restore wrote, and finishes that project', async () => {
    const created = {
      name: 'Network essentials',
      place: 'your RapidCMI5 folder',
      parts: ['12 of 40 files'],
    };
    const outcome = deferred<RestoreOutcome>();
    const props = open({
      host: { kind: 'desktop' },
      onRestore: () => outcome.promise,
    });
    await chooseAndRestore(await craftBackup());
    await press('Cancel');
    expect(props.onStop).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Stopping after the current step…')).toBeVisible();
    expect(button('Cancel')).toBeDisabled();

    await act(async () => outcome.settle({ kind: 'cancelled', created }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Stopped. Network essentials in your RapidCMI5 folder holds 12 of 40 files.',
    );
    expect(screen.queryByText(/open it as it is/i)).not.toBeInTheDocument();

    await press('Finish restoring');
    await waitFor(() => expect(props.onClose).toHaveBeenCalledTimes(1));
    expect(props.onFinish).toHaveBeenCalledWith(created, expect.any(Function));
  });

  it('keeps the choices after a failure and shows a refused name at the field', async () => {
    const onRestore = jest
      .fn<Promise<RestoreOutcome>, []>()
      .mockResolvedValueOnce({
        kind: 'failed',
        field: 'name',
        message: 'This folder exists already.',
      })
      .mockRejectedValueOnce(new Error('lost'));
    open({ onRestore });
    choose(await craftBackup());
    const field = await nameField();
    fireEvent.change(field, { target: { value: 'My copy' } });
    await press('Restore');
    await waitFor(() =>
      expect(field).toHaveAccessibleDescription(
        'This folder exists already. Folder: my-copy',
      ),
    );
    expect(field).toHaveFocus();
    expect(field).toHaveValue('My copy');

    await press('Restore');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'it is not known what was written',
    );
    expect(field).toHaveValue('My copy');
  });

  it('warns about a project with the same course ID before it goes on', async () => {
    const props = open({
      onRestore: async () => ({
        kind: 'done',
        sameCourseIds: [{ courseId: 'https://a.example', project: 'Networks' }],
        notChecked: ['Old labs'],
      }),
    });
    await chooseAndRestore(await craftBackup());
    const [same, notChecked] = await screen.findAllByRole('alert');
    expect(same).toHaveTextContent(
      'Networks has the same course ID. A learning platform will treat both as one course.',
    );
    expect(notChecked).toHaveTextContent(
      "Couldn't check Old labs for the same course ID.",
    );
    expect(props.onClose).not.toHaveBeenCalled();
    await press('Continue');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('names the projects it could not check before it goes on', async () => {
    const props = open({
      onRestore: async () => ({
        kind: 'done',
        sameCourseIds: [],
        notChecked: ['Old labs', 'Radio basics'],
      }),
    });
    await chooseAndRestore(await craftBackup());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "Couldn't check Old labs, Radio basics for the same course ID.",
    );
    expect(dialog()).toHaveAccessibleName('Backup restored');
    expect(props.onClose).not.toHaveBeenCalled();
    await press('Continue');
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('drops an answer that comes after the dialog closed', async () => {
    const props = open();
    choose(await craftBackup());
    await press('Cancel');
    expect(props.onClose).toHaveBeenCalledTimes(1);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(props.loadTakenNames).not.toHaveBeenCalled();
  });
});
