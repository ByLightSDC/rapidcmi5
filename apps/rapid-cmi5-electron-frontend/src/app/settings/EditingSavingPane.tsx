import type { ComponentType } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { Folder, Globe, Laptop } from 'lucide-react';
import type {
  BackupAction,
  OpenProject,
  ProjectDestination,
} from '@rapid-cmi5/react-editor';
import { ButtonMinorUi } from '@rapid-cmi5/ui';

const destinationIcons: Record<
  ProjectDestination['kind'],
  ComponentType<{ size?: number | string }>
> = { browser: Globe, folder: Folder, desktop: Laptop };

const savingTexts: Record<OpenProject['saving'], string> = {
  'on-save': 'Changes are saved when you press Save.',
  automatic: 'Changes are saved a moment after you stop typing.',
};

export interface EditingSavingPaneProps {
  /** The open project as the editor describes it, or null when none is open. */
  project: OpenProject | null;
  /** When the last copy was made elsewhere, in the words of the header. */
  lastCopy?: string;
  /** Null until the project can be backed up. */
  backupAction: BackupAction | null;
}

/** Says where the open project is saved and how. It holds no choice of its own. */
export function EditingSavingPane({
  project,
  lastCopy,
  backupAction,
}: EditingSavingPaneProps) {
  if (!project) {
    return (
      <Typography variant="body2">
        Open a project to see where it saves.
      </Typography>
    );
  }

  const inBrowser = project.destination.kind === 'browser';
  const Icon = destinationIcons[project.destination.kind];
  return (
    <Stack sx={{ gap: 'var(--rc-row)', alignItems: 'flex-start' }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 'var(--rc-gap)',
          maxWidth: '100%',
          padding: 'calc(var(--rc-gap) / 2) var(--rc-gap)',
          borderRadius: 'var(--rc-control-radius)',
          border: '1px solid',
          borderColor: inBrowser ? 'warning.main' : 'divider',
          color: inBrowser ? 'warning.main' : 'text.secondary',
          '& svg': { flex: 'none' },
        }}
      >
        <Icon size={16} />
        <Typography
          component="span"
          variant="body2"
          sx={{ minWidth: 0, overflowWrap: 'anywhere' }}
        >
          {project.chipText}
        </Typography>
      </Box>
      <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
        {project.sentence}
      </Typography>
      {inBrowser && (
        // Both lines can change while the dialog is open. Only the one that
        // changed is spoken then.
        <Stack role="status" aria-atomic="false" sx={{ gap: 'var(--rc-row)' }}>
          {lastCopy && <Typography variant="body2">{lastCopy}</Typography>}
          {project.storageNote && (
            <Typography variant="body2">{project.storageNote}</Typography>
          )}
        </Stack>
      )}
      <Typography variant="body2">
        {savingTexts[project.saving]}
        {/* Without automatic saving, the Save dialog can also commit. */}
        {project.saving === 'automatic' &&
          ' Saving never commits your work to Git.'}
      </Typography>
      {backupAction?.available && (
        <>
          <Typography variant="body2">
            Download a backup to keep a portable copy.
          </Typography>
          <ButtonMinorUi onClick={backupAction.run}>
            Download backup
          </ButtonMinorUi>
        </>
      )}
    </Stack>
  );
}
