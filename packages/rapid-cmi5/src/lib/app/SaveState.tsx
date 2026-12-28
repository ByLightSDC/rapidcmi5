import { useId, type ComponentType, type Ref } from 'react';
import Box from '@mui/material/Box';
import Popover from '@mui/material/Popover';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import {
  CheckCheck,
  ChevronDown,
  Clock,
  Eye,
  LoaderCircle,
  TriangleAlert,
} from 'lucide-react';
import type { BackupAction, OpenProject } from './hostOptions';
import { backupText } from './projectLocationText';
import {
  narrowHeader,
  smallIconSize,
  srOnly,
  useTransitionDuration,
} from './shellLayout';
import { ShellTextButton } from './ShellTextButton';

/** The state of the newest edit, as the session reports it. */
export type SaveStatus =
  | { kind: 'saved'; notCommitted?: boolean; notPushed?: boolean }
  | { kind: 'editing' }
  | { kind: 'saving' }
  | { kind: 'draft-only' }
  | { kind: 'failed' }
  | { kind: 'memory-only' }
  | { kind: 'read-only' };

/** Each action shows in the popover only while it is passed. */
export interface SaveActions {
  onSaveNow?: () => void;
  onRetry?: () => void;
  onReconnectFolder?: () => void;
  onTakeOver?: () => void;
  onDownloadLatestEdits?: () => void;
  onShowInFolder?: () => void;
  onEarlierVersions?: () => void;
  onReviewChanges?: () => void;
}

export interface SaveView {
  status: SaveStatus;
  /** When it was saved, or why it was not. */
  detail?: string;
  actions: SaveActions;
}

type Tone = 'good' | 'quiet' | 'attention' | 'problem';

const looks: Record<
  SaveStatus['kind'],
  {
    text: string;
    /** What still fits on a narrow header. */
    shortText?: string;
    tone: Tone;
    Icon: ComponentType<{ size?: number | string }>;
  }
> = {
  saved: { text: 'Saved', tone: 'good', Icon: CheckCheck },
  editing: { text: 'Not saved yet', tone: 'quiet', Icon: Clock },
  saving: { text: 'Saving…', tone: 'quiet', Icon: LoaderCircle },
  'draft-only': {
    text: 'Kept as a draft only',
    shortText: 'Draft only',
    tone: 'attention',
    Icon: TriangleAlert,
  },
  failed: { text: "Couldn't save", tone: 'problem', Icon: TriangleAlert },
  'memory-only': {
    text: 'Kept in this window only',
    shortText: 'Not saved',
    tone: 'problem',
    Icon: TriangleAlert,
  },
  'read-only': {
    text: 'Read only · open in another tab',
    shortText: 'Read only',
    tone: 'attention',
    Icon: Eye,
  },
};

const colours: Record<Tone, string> = {
  good: 'success.main',
  quiet: 'text.secondary',
  attention: 'warning.main',
  problem: 'error.main',
};

export function saveStatusText(status: SaveStatus) {
  const parts = [looks[status.kind].text];
  if (status.kind === 'saved') {
    if (status.notCommitted) parts.push('Not committed');
    if (status.notPushed) parts.push('Not pushed');
  }
  return parts.join(' · ');
}

/** The one save control of the header. It opens the save popover. */
export function SaveStateButton({
  status,
  open,
  onOpen,
  buttonRef,
}: {
  status: SaveStatus;
  open: boolean;
  onOpen: (anchor: HTMLElement) => void;
  buttonRef?: Ref<HTMLButtonElement>;
}) {
  const { tone, Icon, shortText } = looks[status.kind];
  const text = saveStatusText(status);
  const urgent = tone === 'problem' || tone === 'attention';
  return (
    <>
      <ShellTextButton
        ref={buttonRef}
        aria-label={`${text}. Save options`}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={text}
        onClick={(event) => onOpen(event.currentTarget)}
        sx={{
          flex: 'none',
          color: urgent ? colours[tone] : 'text.secondary',
          // A problem keeps its text on a narrow header, where a quiet state shows its icon.
          [narrowHeader]: {
            '& [data-part="text"]':
              urgent && !shortText ? {} : { display: 'none' },
            '& [data-part="short"]': { display: 'inline' },
            '& [data-part="more"]': { display: 'none' },
          },
        }}
      >
        <Box
          component="span"
          sx={{ display: 'inline-flex', color: colours[tone] }}
        >
          <Icon size={smallIconSize} />
        </Box>
        <span data-part="text">{text}</span>
        {shortText && (
          <Box component="span" data-part="short" sx={{ display: 'none' }}>
            {shortText}
          </Box>
        )}
        <ChevronDown size={smallIconSize} data-part="more" aria-hidden="true" />
      </ShellTextButton>
      <Box component="span" role="status" sx={srOnly}>
        {urgent ? text : ''}
      </Box>
    </>
  );
}

const actionLabels: [keyof SaveActions, string][] = [
  ['onRetry', 'Retry'],
  ['onReconnectFolder', 'Reconnect folder'],
  ['onTakeOver', 'Take over'],
  ['onDownloadLatestEdits', 'Download my latest edits'],
  ['onSaveNow', 'Save now'],
  ['onShowInFolder', 'Show in folder'],
  ['onEarlierVersions', 'Earlier versions of this slide'],
  ['onReviewChanges', 'Review changes'],
];

/**
 * The shell of the save popover. It says where the project is saved and offers
 * the actions it is given. The save flow itself is wired in later.
 */
export function SavePopover({
  anchor,
  onClose,
  project,
  save,
  backupAction,
}: {
  anchor: HTMLElement | null;
  onClose: () => void;
  project: OpenProject;
  save?: SaveView;
  backupAction?: BackupAction;
}) {
  const titleId = useId();
  const duration = useTransitionDuration();
  const { destination, sentence, storageNote } = project;
  const lastCopy = backupText(project);
  const run = (action: () => void) => () => {
    onClose();
    action();
  };

  return (
    <Popover
      open={anchor !== null}
      anchorEl={anchor}
      onClose={onClose}
      transitionDuration={duration}
      anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
      transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      slotProps={{
        paper: { role: 'dialog', 'aria-labelledby': titleId },
      }}
    >
      <Stack
        sx={{ padding: 2, gap: 1, maxWidth: 360, alignItems: 'flex-start' }}
      >
        <Typography
          id={titleId}
          component="h2"
          variant="body1"
          sx={{ fontWeight: 'fontWeightBold' }}
        >
          {save ? saveStatusText(save.status) : 'Where this project is saved'}
        </Typography>
        {save?.detail && <Typography variant="body2">{save.detail}</Typography>}
        <Typography variant="body2">{sentence}</Typography>
        {destination.kind === 'desktop' && destination.fullPath && (
          <Typography
            variant="body2"
            sx={{ overflowWrap: 'anywhere', color: 'text.secondary' }}
          >
            {destination.fullPath}
          </Typography>
        )}
        {lastCopy && <Typography variant="body2">{lastCopy}</Typography>}
        {storageNote && <Typography variant="body2">{storageNote}</Typography>}
        {save &&
          actionLabels.map(([key, label]) => {
            const action = save.actions[key];
            return (
              action && (
                <ShellTextButton key={key} onClick={run(action)}>
                  {label}
                </ShellTextButton>
              )
            );
          })}
        {backupAction && (
          <ShellTextButton
            disabled={!backupAction.available}
            onClick={run(backupAction.run)}
          >
            Download backup
          </ShellTextButton>
        )}
      </Stack>
    </Popover>
  );
}
