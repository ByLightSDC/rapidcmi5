import { useState } from 'react';
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { ProductThemeProvider } from '@rapid-cmi5/ui';
import {
  BackupOutcome,
  DownloadBackupDialog,
  DownloadBackupDialogProps,
} from './DownloadBackupDialog';

function Opener(props: DownloadBackupDialogProps) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <ProductThemeProvider preference="light">
      <button onClick={() => setIsOpen(true)}>Backup…</button>
      {isOpen && (
        <DownloadBackupDialog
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

function open(...outcomes: (BackupOutcome | Error)[]) {
  const answers = [...outcomes];
  const onDownload = jest.fn<
    Promise<BackupOutcome>,
    Parameters<DownloadBackupDialogProps['onDownload']>
  >(async () => {
    const answer = answers.shift();
    if (!answer) return new Promise(() => undefined);
    if (answer instanceof Error) throw answer;
    return answer;
  });
  const onStop = jest.fn();
  const onClose = jest.fn();
  render(
    <Opener
      projectName="Network essentials"
      onDownload={onDownload}
      onStop={onStop}
      onClose={onClose}
    />,
  );
  const opener = screen.getByRole('button', { name: 'Backup…' });
  opener.focus();
  fireEvent.click(opener);
  return { onDownload, onStop, onClose, opener };
}

const press = (name: string) =>
  act(async () => screen.getByRole('button', { name }).click());

describe('before the download', () => {
  it('lists what is left out and warns about history', () => {
    const { onDownload } = open();
    const dialog = screen.getByRole('dialog', { name: 'Download backup' });
    expect(dialog).toHaveTextContent('Git settings and hooks');
    expect(dialog).toHaveTextContent('Recovery drafts');
    expect(
      screen.getByRole('checkbox', { name: 'Include Git history' }),
    ).toBeChecked();
    expect(screen.getByRole('alert')).toHaveTextContent(
      "History can contain files you deleted later, including private ones. RapidCMI5 can't find a password",
    );
    expect(onDownload).not.toHaveBeenCalled();
  });

  it('can leave the history out, and says what that costs', async () => {
    const { onDownload } = open({ kind: 'cancelled' });
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Include Git history' }),
    );
    expect(screen.getByRole('alert')).toHaveTextContent(
      'the copy will not be able to sync with its remote',
    );
    await press('Download');
    expect(onDownload).toHaveBeenCalledWith(
      { history: false },
      expect.any(Function),
    );
  });
});

describe('the download', () => {
  it('runs once, names its steps and stops only when asked', async () => {
    const { onDownload, onStop, onClose } = open();
    act(() => {
      const button = screen.getByRole('button', { name: 'Download' });
      button.click();
      button.click();
    });
    expect(onDownload).toHaveBeenCalledTimes(1);
    act(() => onDownload.mock.calls[0][1]('packing'));
    expect(screen.getByRole('status')).toHaveTextContent('Packing…');
    expect(screen.getByRole('status')).toHaveFocus();

    expect(screen.queryByRole('button', { name: 'Close' })).toBeNull();
    fireEvent.keyDown(screen.getByRole('status'), { key: 'Escape' });
    expect(onClose).not.toHaveBeenCalled();
    await press('Cancel');
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Stopping after the current step…',
    );
  });

  const results: [string, BackupOutcome | Error, RegExp][] = [
    [
      'a browser download as requested only',
      { kind: 'done', tooLargeToReopen: false },
      /^Download requested\./,
    ],
    [
      'the path of a saved file',
      { kind: 'done', savedTo: '/home/ada/net.zip', tooLargeToReopen: false },
      /^Backup saved to \/home\/ada\/net\.zip$/,
    ],
    [
      'a backup too large to open again as saved, with a warning',
      { kind: 'done', savedTo: '/net.zip', tooLargeToReopen: true },
      /^Backup saved to \/net\.zip.*too large for Open backup/,
    ],
    ['a cancel', { kind: 'cancelled' }, /^No backup was saved\.$/],
    [
      'the file that could not be read',
      { kind: 'failed', file: 'network/map.png' },
      /^Couldn't read network\/map\.png\. No backup was saved\. Your project is unchanged\.$/,
    ],
    [
      'a failure without a report',
      new Error('lost'),
      /^No backup was saved\. Your project is unchanged\.$/,
    ],
  ];

  it.each(results)('reports %s', async (_, outcome, text) => {
    const { onClose, opener } = open(outcome);
    await press('Download');
    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(text);
    expect(status).toHaveFocus();
    await press('Close');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(opener).toHaveFocus();
  });

  it('offers the files only when the history is declined', async () => {
    const { onDownload } = open(
      { kind: 'history-declined' },
      { kind: 'done', tooLargeToReopen: false },
    );
    await press('Download');
    expect(screen.getByRole('status')).toHaveTextContent(
      "This project's history holds files a backup must leave out. Back up the files only? The copy will not be able to sync with its remote.",
    );
    await press('Back up the files only');
    expect(onDownload.mock.calls.map(([options]) => options)).toEqual([
      { history: true },
      { history: false },
    ]);
    expect(screen.getByRole('status')).toHaveTextContent('Download requested');
  });

  it('can be tried again after a failure', async () => {
    const { onDownload } = open(
      { kind: 'failed', message: 'The disk is full.' },
      { kind: 'cancelled' },
    );
    await press('Download');
    expect(screen.getByRole('status')).toHaveTextContent('The disk is full.');
    await press('Try again');
    expect(onDownload).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('status')).toHaveTextContent('No backup was saved');
  });
});
