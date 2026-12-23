import { useEffect, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Checkbox from '@mui/material/Checkbox';
import FormControlLabel from '@mui/material/FormControlLabel';
import Typography from '@mui/material/Typography';
import { BackupDialogFrame } from './BackupDialogFrame';
import { useSingleRun } from './useSingleRun';

export type BackupStep = 'reading' | 'packing' | 'saving';

export type BackupOutcome =
  | {
      kind: 'done';
      /** The path the desktop app wrote. A browser does not confirm a download. */
      savedTo?: string;
      /** True when Open backup on this host would refuse the file for its size. */
      tooLargeToReopen: boolean;
    }
  | { kind: 'cancelled' }
  /** The history holds files a backup leaves out, or cannot be copied safely. */
  | { kind: 'history-declined' }
  | { kind: 'failed'; file?: string; message?: string };

export interface DownloadBackupDialogProps {
  projectName: string;
  /** Reads the project and saves the backup. It never changes the project. */
  onDownload: (
    options: { history: boolean },
    onStep: (step: BackupStep) => void,
  ) => Promise<BackupOutcome>;
  /** Asks the running download to stop. Its outcome says how it ended. */
  onStop: () => void;
  onClose: () => void;
}

const stepTexts: Record<BackupStep, string> = {
  reading: 'Reading files…',
  packing: 'Packing…',
  saving: 'Saving…',
};

const exclusions = [
  'Git settings and hooks',
  'User names, passwords and tokens for the remote',
  'Editor caches',
  'Recovery drafts',
  'Data that only instructors may see',
];

type Phase =
  | { kind: 'ready' }
  | { kind: 'running'; step?: BackupStep; isStopping: boolean }
  | BackupOutcome;

function buttonsFor(phase: Phase): string[] {
  switch (phase.kind) {
    case 'ready':
    case 'running':
      return ['Cancel', 'Download'];
    case 'history-declined':
      return ['Cancel', 'Back up the files only'];
    case 'done':
      return ['Close'];
    case 'cancelled':
    case 'failed':
      return ['Close', 'Try again'];
  }
}

function OutcomeMessage({ outcome }: { outcome: BackupOutcome }) {
  switch (outcome.kind) {
    case 'done':
      return (
        <>
          {outcome.savedTo === undefined ? (
            <Alert severity="info">
              Download requested. Check your browser&apos;s downloads for the
              file.
            </Alert>
          ) : (
            <Alert severity="success">Backup saved to {outcome.savedTo}</Alert>
          )}
          {outcome.tooLargeToReopen && (
            <Alert severity="warning">
              This backup is complete, but it is too large for Open backup in
              this app. Keep the original project as well.
            </Alert>
          )}
        </>
      );
    case 'cancelled':
      return <Alert severity="info">No backup was saved.</Alert>;
    case 'history-declined':
      return (
        <Alert severity="warning">
          This project&apos;s history holds files a backup must leave out. Back
          up the files only? The copy will not be able to sync with its remote.
        </Alert>
      );
    case 'failed':
      return (
        <Alert severity="error">
          {outcome.file !== undefined && `Couldn't read ${outcome.file}. `}
          {outcome.message !== undefined && `${outcome.message} `}
          No backup was saved. Your project is unchanged.
        </Alert>
      );
  }
}

/** Says what a backup holds and leaves out, then downloads it. */
export function DownloadBackupDialog({
  projectName,
  onDownload,
  onStop,
  onClose,
}: DownloadBackupDialogProps) {
  const [phase, setPhase] = useState<Phase>({ kind: 'ready' });
  const [withHistory, setWithHistory] = useState(true);
  const statusRef = useRef<HTMLDivElement>(null);
  const run = useSingleRun();
  const isRunning = phase.kind === 'running';
  const isAsking = phase.kind === 'ready' || isRunning;

  // The button that was pressed is turned off or replaced, so the focus moves
  // to the text that says what happens now.
  useEffect(() => {
    if (phase.kind !== 'ready') statusRef.current?.focus();
  }, [phase.kind]);

  const download = (history: boolean) =>
    run(
      () => {
        setPhase({ kind: 'running', isStopping: false });
        return onDownload({ history }, (step) =>
          setPhase((known) =>
            known.kind === 'running' ? { ...known, step } : known,
          ),
        );
      },
      setPhase,
      () => setPhase({ kind: 'failed' }),
    );

  const cancel = () => {
    if (phase.kind !== 'running') {
      onClose();
    } else if (!phase.isStopping) {
      setPhase({ ...phase, isStopping: true });
      statusRef.current?.focus();
      onStop();
    }
  };

  const handleButton = (button: string) => {
    switch (button) {
      case 'Download':
      case 'Try again':
        download(withHistory);
        break;
      case 'Back up the files only':
        setWithHistory(false);
        download(false);
        break;
      default:
        cancel();
    }
  };

  return (
    <BackupDialogFrame
      testId="download-backup-dialog"
      title="Download backup"
      buttons={buttonsFor(phase)}
      disabledButtons={isRunning && phase.isStopping ? ['Cancel'] : []}
      disableSubmit={isRunning}
      onButton={handleButton}
      onEscape={() => {
        if (!isRunning) onClose();
      }}
    >
      {isAsking && (
        <>
          <Typography>
            The backup is one ZIP file with every file of{' '}
            <strong>{projectName}</strong>, media included. RapidCMI5 can open
            it as a new project.
          </Typography>
          <Box>
            <FormControlLabel
              control={
                <Checkbox
                  checked={withHistory}
                  disabled={isRunning}
                  onChange={(event) => setWithHistory(event.target.checked)}
                />
              }
              label="Include Git history"
            />
            <Alert severity="warning">
              {withHistory
                ? 'History can contain files you deleted later, including private ones.'
                : 'Without history, the copy will not be able to sync with its remote.'}{' '}
              RapidCMI5 can&apos;t find a password that was typed into a course
              file, so check for that before you share the backup.
            </Alert>
          </Box>
          <Box>
            <Typography component="h3" variant="subtitle2">
              Always left out
            </Typography>
            <Box component="ul" sx={{ m: 0, pl: 3 }}>
              {exclusions.map((exclusion) => (
                <Typography key={exclusion} component="li" variant="body2">
                  {exclusion}
                </Typography>
              ))}
            </Box>
          </Box>
        </>
      )}
      <Box
        ref={statusRef}
        tabIndex={-1}
        role="status"
        sx={{
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          outline: 'none',
        }}
      >
        {phase.kind === 'running' && (
          <Typography>
            {phase.isStopping
              ? 'Stopping after the current step…'
              : phase.step
                ? stepTexts[phase.step]
                : 'Starting…'}
          </Typography>
        )}
        {!isAsking && <OutcomeMessage outcome={phase} />}
      </Box>
    </BackupDialogFrame>
  );
}
