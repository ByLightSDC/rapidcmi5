import { useId, useRef, type ComponentType, type Ref } from 'react';
import Box from '@mui/material/Box';
import Link from '@mui/material/Link';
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
import { controlSizes } from '@rapid-cmi5/ui';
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

const saveLineId = 'save-line';

/** Whether the author can see the save line, which a closed or a short outline hides. */
export function isSaveLineInView() {
  const line = document.getElementById(saveLineId);
  const box = line?.getBoundingClientRect();
  if (!line || !box?.width || line.closest('[aria-hidden="true"], [inert]'))
    return false;
  const shown = document.elementFromPoint(
    box.left + box.width / 2,
    box.top + box.height / 2,
  );
  return line.contains(shown);
}

/**
 * The save state in one quiet line, empty while there is nothing to say. A
 * screen reader hears a save and a failure, so the region is there before them.
 */
export function SaveLine({
  kind,
  announce,
  running,
  time,
  hasStepLeft,
  hasFieldLeft,
  onRetry,
}: {
  kind?: SaveStatus['kind'];
  announce?: boolean;
  running?: boolean;
  /** When the course was written, in the format of the author. */
  time?: string;
  /** The files are written, but a later step of the save failed. */
  hasStepLeft?: boolean;
  /** Only the text of a field is not saved, and a retry cannot save it. */
  hasFieldLeft?: boolean;
  onRetry: () => void;
}) {
  const line = useRef<HTMLDivElement>(null);
  const look = kind && looks[kind];
  const failed = kind === 'failed';
  const isPartLeft = hasStepLeft || hasFieldLeft;
  const tone = isPartLeft ? 'attention' : look?.tone;
  const Icon = isPartLeft ? TriangleAlert : look?.Icon;
  const text = hasFieldLeft
    ? 'One field is not saved'
    : look && [look.text, time].filter(Boolean).join(' ');
  const problem = hasStepLeft
    ? `${text}, one step left.`
    : failed && `${text}.`;
  const isSaved = kind === 'saved' && !problem;
  const announceSaved = isSaved && announce;
  return (
    <Stack
      ref={line}
      direction="row"
      tabIndex={-1}
      id={saveLineId}
      data-testid="save-line"
      sx={{
        alignItems: 'center',
        gap: 1,
        marginTop: 1,
        paddingInline: 0.5,
        // The button above stays in its place when the first state shows.
        minHeight: '1lh',
        fontSize: controlSizes.text,
        lineHeight: controlSizes.leading,
        color:
          tone && (problem || hasFieldLeft) ? colours[tone] : 'text.secondary',
      }}
    >
      {Icon && tone && (
        <Box
          component="span"
          aria-hidden
          sx={{ display: 'inline-flex', color: colours[tone] }}
        >
          <Icon size={smallIconSize} />
        </Box>
      )}
      <span>
        <span
          role={announceSaved ? 'status' : undefined}
          aria-live={isSaved && !announce && !running ? undefined : 'polite'}
        >
          {announceSaved ? text : problem}
        </span>{' '}
        {problem ? (
          <Link
            component="button"
            type="button"
            variant="inherit"
            onClick={() => {
              // The button goes with the failure, and the focus must not.
              line.current?.focus();
              onRetry();
            }}
          >
            Try again
          </Link>
        ) : (
          !announceSaved && text
        )}
      </span>
    </Stack>
  );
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
 * The shell of the save popover. It says where the project is kept and offers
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
          {save ? saveStatusText(save.status) : 'Where this project is kept'}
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
