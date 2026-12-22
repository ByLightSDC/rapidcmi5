import type { Meta, StoryObj } from '@storybook/react-webpack5';
import { useState } from 'react';
import Button from '@mui/material/Button';
import { screen, userEvent, waitFor } from 'storybook/test';
import { OPEN_BACKUP_LIMITS } from './archiveChecks';
import {
  OpenBackupDialog,
  OpenBackupDialogProps,
  RestoreOutcome,
} from './OpenBackupDialog';
import { nameRulesFor } from './test/nameRules';
import {
  courseFiles,
  courseYaml,
  craftBackup,
  craftPackage,
  craftZip,
  historyFiles,
} from './test/zipFixtures';

const never = () => new Promise<never>(() => undefined);

const unfinished = {
  name: 'Network essentials',
  place: 'the folder Courses',
  parts: ['its Git history', '12 of 40 files'],
};

/** Starts open, and keeps the button that opened it so the focus can go back. */
function OpenedDialog(props: OpenBackupDialogProps) {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <>
      <Button variant="outlined" onClick={() => setIsOpen(true)}>
        Open backup
      </Button>
      {isOpen && (
        <OpenBackupDialog {...props} onClose={() => setIsOpen(false)} />
      )}
    </>
  );
}

const meta: Meta<OpenBackupDialogProps> = {
  title: 'Projects/Open backup',
  component: OpenBackupDialog,
  render: (args) => <OpenedDialog {...args} />,
  args: {
    host: { kind: 'web', canPickFolder: true },
    loadNameRules: async () => nameRulesFor(),
    freeBrowserSpace: async () => 2_000_000_000,
    onRestore: async () => ({
      kind: 'done',
      sameCourseIds: [],
      notChecked: [],
    }),
    onFinish: async () => ({ kind: 'done', sameCourseIds: [], notChecked: [] }),
    onStop: () => undefined,
    onClose: () => undefined,
  },
};

export default meta;

type Story = StoryObj<OpenBackupDialogProps>;

const withHistory = () => craftBackup({ ...courseFiles, ...historyFiles });

async function choose(file: File) {
  await userEvent.upload(await screen.findByTestId('open-backup-file'), file);
}

/** Chooses a file that is refused. The other file is then one key press away. */
const refused =
  (craft: () => File | Promise<File>): Story['play'] =>
  async () => {
    await choose(await craft());
    await screen.findByText(/No project was created/);
  };

/** Chooses a backup and waits until its project can be restored. */
const chosen =
  (craft: () => Promise<File> = withHistory): Story['play'] =>
  async () => {
    await choose(await craft());
    await screen.findByRole('textbox', { name: /Project name/ });
  };

async function press(name: string) {
  const button = await screen.findByRole('button', { name });
  await waitFor(() => {
    if (button.hasAttribute('disabled')) throw new Error(`${name} is off.`);
  });
  await userEvent.click(button);
}

/** Chooses a backup and presses Restore. */
const restored = (craft?: () => Promise<File>): Story['play'] =>
  async function play(context) {
    await chosen(craft)?.(context);
    await press('Restore');
  };

export const ChooseAFile: Story = {};

export const Checking: Story = {
  play: async () => {
    const file = await withHistory();
    const part = new Blob([]);
    part.arrayBuffer = never;
    file.slice = () => part;
    await choose(file);
    await screen.findByText('Checking…');
  },
};

/** The size comes from the file, so none of its bytes is read. */
export const RefusedForItsSize: Story = {
  play: refused(async () => {
    const file = await withHistory();
    Object.defineProperty(file, 'size', {
      value: OPEN_BACKUP_LIMITS.bytes + 1,
    });
    return file;
  }),
};

export const RefusedForItsEntries: Story = {
  play: refused(() => craftZip([], { count: OPEN_BACKUP_LIMITS.entries + 1 })),
};

export const RefusedAnotherZip: Story = {
  play: refused(() => craftZip([{ name: 'notes.md' }], {}, 'notes.zip')),
};

export const RefusedNewerVersion: Story = {
  play: refused(() =>
    craftBackup(courseFiles, { manifest: { formatVersion: 2 } }),
  ),
};

export const RefusedDescription: Story = {
  play: refused(() => craftBackup(courseFiles, { manifestText: '{' })),
};

export const RefusedCoursePackage: Story = {
  play: refused(() => craftPackage()),
};

export const RefusedUnsafeNames: Story = {
  play: refused(() =>
    craftBackup(courseFiles, {
      extraEntries: [{ name: `${'../'.repeat(12)}other-project/RC5.yaml` }],
    }),
  ),
};

export const RefusedMissingCourse: Story = {
  play: refused(() =>
    craftBackup(courseFiles, { leaveOut: ['network/RC5.yaml'] }),
  ),
};

export const RefusedOutsideReference: Story = {
  play: refused(() =>
    craftBackup({
      'network/RC5.yaml': courseYaml({ filepath: '../../other/slide.md' }),
    }),
  ),
};

export const ReadyToRestore: Story = { play: chosen() };

export const ReadyOnDesktop: Story = {
  args: { host: { kind: 'desktop' } },
  play: chosen(),
};

export const ReadyWithoutAFolderPicker: Story = {
  args: { host: { kind: 'web', canPickFolder: false } },
  play: chosen(),
};

export const EmptyProjectWithoutHistory: Story = {
  play: chosen(() => craftBackup({})),
};

export const CourseThatCannotBeRead: Story = {
  play: chosen(() => craftBackup({ 'network/RC5.yaml': 'blocks: [' })),
};

/** The name of the backup is taken, so the field starts with the free one. */
export const FreeName: Story = {
  args: { loadNameRules: async () => nameRulesFor(['network-essentials']) },
  play: chosen(),
};

export const TakenName: Story = {
  args: { loadNameRules: async () => nameRulesFor(['network-essentials']) },
  play: async (context) => {
    await chosen()?.(context);
    const field = screen.getByRole('textbox', { name: /Project name/ });
    await userEvent.clear(field);
    await userEvent.type(field, 'Network Essentials');
    await press('Restore');
  },
};

const longName =
  'Introduction to network operations and incident response for new analysts, second edition, spring 26';

export const LongNameWithRoomForTheSuffix: Story = {
  args: {
    loadNameRules: async () =>
      nameRulesFor([nameRulesFor().folderName(longName)]),
  },
  play: chosen(() =>
    craftBackup(courseFiles, { manifest: { projectName: longName } }),
  ),
};

export const NamesCannotBeListed: Story = {
  args: { loadNameRules: () => Promise.reject(new Error('Not readable')) },
  play: async () => {
    await choose(await withHistory());
    await screen.findByText(/Can't check the project names/);
  },
};

export const TooLittleRoomInTheBrowser: Story = {
  args: { freeBrowserSpace: async () => 200 },
  play: async (context) => {
    await chosen()?.(context);
    await userEvent.click(screen.getByLabelText('In this browser only'));
    await screen.findByRole('textbox', { name: /Project name/ });
    await press('Restore');
    await screen.findByText(/this browser has/);
  },
};

export const TooLittleRoomWithoutAFolderPicker: Story = {
  args: {
    host: { kind: 'web', canPickFolder: false },
    freeBrowserSpace: async () => 200,
  },
  play: async (context) => {
    await restored()?.(context);
    await screen.findByText(/this browser has/);
  },
};

export const Restoring: Story = {
  args: {
    onRestore: (_request, onStep) => {
      onStep('extracting');
      return never();
    },
  },
  play: restored(),
};

export const Stopping: Story = {
  args: { onRestore: never },
  play: async (context) => {
    await restored()?.(context);
    await press('Cancel');
  },
};

export const StoppedAndUnfinished: Story = {
  args: {
    onRestore: async (): Promise<RestoreOutcome> => ({
      kind: 'cancelled',
      created: unfinished,
    }),
  },
  play: restored(),
};

export const FailedAndUnfinished: Story = {
  args: {
    onRestore: async (): Promise<RestoreOutcome> => ({
      kind: 'failed',
      message: 'The disk is full.',
      created: unfinished,
    }),
  },
  play: restored(),
};

export const FailedBeforeWriting: Story = {
  args: {
    onRestore: async (): Promise<RestoreOutcome> => ({
      kind: 'failed',
      message: 'The folder could not be created. No project was created.',
    }),
  },
  play: restored(),
};

export const SameCourseId: Story = {
  args: {
    onRestore: async (): Promise<RestoreOutcome> => ({
      kind: 'done',
      sameCourseIds: [
        {
          courseId: 'https://example.com/network-essentials',
          project: 'Networks 2025',
        },
      ],
      notChecked: [],
    }),
  },
  play: restored(),
};

export const CourseIdsNotChecked: Story = {
  args: {
    onRestore: async (): Promise<RestoreOutcome> => ({
      kind: 'done',
      sameCourseIds: [],
      notChecked: ['Old labs', 'Radio basics'],
    }),
  },
  play: restored(),
};
