import type { Meta, StoryObj } from '@storybook/react-webpack5';
import { useState } from 'react';
import Button from '@mui/material/Button';
import { screen, userEvent } from 'storybook/test';
import {
  BackupOutcome,
  DownloadBackupDialog,
  DownloadBackupDialogProps,
} from './DownloadBackupDialog';

const never = () => new Promise<never>(() => undefined);

/** Starts open, and keeps the button that opened it so the focus can go back. */
function OpenedDialog(props: DownloadBackupDialogProps) {
  const [isOpen, setIsOpen] = useState(true);
  return (
    <>
      <Button variant="outlined" onClick={() => setIsOpen(true)}>
        Download backup
      </Button>
      {isOpen && (
        <DownloadBackupDialog {...props} onClose={() => setIsOpen(false)} />
      )}
    </>
  );
}

const meta: Meta<DownloadBackupDialogProps> = {
  title: 'Projects/Download backup',
  component: DownloadBackupDialog,
  render: (args) => <OpenedDialog {...args} />,
  args: {
    projectName: 'Network essentials',
    onDownload: async () => ({ kind: 'done', tooLargeToReopen: false }),
    onStop: () => undefined,
    onClose: () => undefined,
  },
};

export default meta;

type Story = StoryObj<DownloadBackupDialogProps>;

const press = async (name: string) =>
  userEvent.click(await screen.findByRole('button', { name }));

const endsWith = (outcome: BackupOutcome): Story => ({
  args: { onDownload: async () => outcome },
  play: () => press('Download'),
});

export const BeforeTheDownload: Story = {};

export const WithoutHistory: Story = {
  play: async () =>
    userEvent.click(
      await screen.findByRole('checkbox', { name: 'Include Git history' }),
    ),
};

export const Packing: Story = {
  args: {
    onDownload: (_options, onStep) => {
      onStep('packing');
      return never();
    },
  },
  play: () => press('Download'),
};

export const Stopping: Story = {
  args: { onDownload: never },
  play: async () => {
    await press('Download');
    await press('Cancel');
  },
};

export const RequestedInTheBrowser = endsWith({
  kind: 'done',
  tooLargeToReopen: false,
});

export const SavedOnDesktop = endsWith({
  kind: 'done',
  savedTo: '/home/ada/Backups/network-essentials.zip',
  tooLargeToReopen: false,
});

export const TooLargeToOpenAgain = endsWith({
  kind: 'done',
  tooLargeToReopen: true,
});

export const Cancelled = endsWith({ kind: 'cancelled' });

export const HistoryDeclined = endsWith({ kind: 'history-declined' });

export const FileThatCannotBeRead = endsWith({
  kind: 'failed',
  file: 'network/start/Assets/map.png',
});
