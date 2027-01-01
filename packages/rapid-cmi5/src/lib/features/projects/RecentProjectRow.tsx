import { useId, useRef, useState } from 'react';
import {
  Box,
  Button,
  ButtonBase,
  Chip,
  styled,
  Typography,
} from '@mui/material';
import {
  Ellipsis,
  BookOpen,
  ChevronRight,
  Download,
  FolderSearch,
  FolderMinus,
  Trash2,
  Folder,
  Laptop,
  Pin,
  Globe,
  TriangleAlert,
  type LucideIcon,
} from 'lucide-react';
import {
  ActionMenu,
  ToolButton,
  projectsLayout as layout,
  controlSizes,
} from '@rapid-cmi5/ui';
import { sampleCounts, sampleTitles } from '../../services/course/sandboxIntro';
import type { CreatedParts, HostError } from './projectHost';
import {
  accessText,
  actionErrorText,
  backupText,
  chipText,
  clearingText,
  createdText,
  destinationSentence,
  ProjectFacts,
  remoteText,
  sameNameContext,
  timeText,
} from './projectLocation';
import type { ProjectRow } from './useRecentProjects';

const ProjectArt = styled('span')(layout.art);
const ProjectLine = styled('div')({
  display: 'grid',
  alignItems: 'center',
  ...layout.row,
});
const Summary = styled('div')({
  display: 'flex',
  alignItems: 'center',
  gap: layout.artGap,
  minWidth: 0,
});

/**
 * Whether choosing the row can open the project, possibly after a question. A
 * folder that was not found may be back when its drive is connected again.
 */
function canOpen({ entry }: ProjectRow): boolean {
  return ['ready', 'needs-permission', 'open-elsewhere', 'not-found'].includes(
    entry.access,
  );
}

/** Whether another folder can help. A folder that works is never replaced. */
function hasFolderProblem({ entry }: ProjectRow): boolean {
  return ['denied', 'unavailable', 'stalled', 'not-found'].includes(
    entry.access,
  );
}

/** Whether a backup can be made. A project that another program holds is not read. */
export function canBackUp({ ref, entry }: ProjectRow): boolean {
  return (
    ref !== undefined && ['ready', 'needs-permission'].includes(entry.access)
  );
}

function LocationChip({
  entry,
  sitesExpire,
}: {
  entry: ProjectFacts;
  sitesExpire: boolean;
}) {
  const { kind } = entry.destination;
  const warns = kind === 'browser' || entry.access === 'needs-permission';
  const Icon: LucideIcon = warns
    ? TriangleAlert
    : kind === 'folder'
      ? Folder
      : Laptop;
  return (
    <Chip
      component="span"
      size="small"
      variant="outlined"
      color={warns ? 'warning' : 'default'}
      icon={<Icon size={controlSizes.smallIcon} aria-hidden="true" />}
      label={chipText(entry)}
      title={destinationSentence(entry.destination, sitesExpire)}
      sx={{
        height: 'auto',
        maxWidth: '100%',
        '& .MuiChip-icon': { flexShrink: 0 },
        '& .MuiChip-label': { whiteSpace: 'normal', overflowWrap: 'anywhere' },
      }}
    />
  );
}

/** Says why an action of the row failed. It takes the focus when that happens. */
function RowMessage({
  action,
  isError,
  children,
}: {
  action: 'open' | 'locate';
  isError: boolean;
  children: string;
}) {
  return (
    <Box
      data-row-message={action}
      tabIndex={-1}
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        color: isError ? 'error.main' : 'warning.main',
        overflowWrap: 'anywhere',
        '&:focus': {
          outline: 'var(--rc-focus-width) solid var(--rc-focus)',
          outlineOffset: 'var(--rc-focus-width)',
        },
      }}
    >
      <Box component="span" sx={{ display: 'flex', flexShrink: 0 }}>
        <TriangleAlert size={controlSizes.smallIcon} aria-hidden="true" />
      </Box>
      <span>{children}</span>
    </Box>
  );
}

export interface RecentProjectRowProps {
  row: ProjectRow;
  /** Another listed project has the same name, so this row shows what tells them apart. */
  sharesName: boolean;
  /** Whether this browser deletes the data of sites that are not visited. */
  sitesExpire: boolean;
  isOpening: boolean;
  isDisabled: boolean;
  isRemoving: boolean;
  /** Whether the app can ask for the folder of a project again. */
  canLocate: boolean;
  /** Why the last choice of this row was not taken. */
  refusal?: string;
  error?: HostError;
  locateError?: HostError;
  removeError?: HostError;
  created?: CreatedParts;
  onOpen: () => void;
  onRetry: () => void;
  onLocate: () => void;
  onForget: () => void;
  /** Without it the row offers no removal from the browser. */
  onRemoveClosed?: () => void;
  onDownloadBackup?: () => void;
}

/** One project in the list, with its place, its times, its problem and its menu. */
export function RecentProjectRow({
  row,
  sharesName,
  sitesExpire,
  isOpening,
  isDisabled,
  isRemoving,
  canLocate,
  refusal,
  error,
  locateError,
  removeError,
  created,
  onOpen,
  onRetry,
  onLocate,
  onForget,
  onRemoveClosed,
  onDownloadBackup,
}: RecentProjectRowProps) {
  const { entry, ref, onlyShortcut } = row;
  const { name, destination, access } = entry;
  const id = useId();
  const optionsButton = useRef<HTMLButtonElement>(null);
  const afterMenu = useRef<() => void>();
  const [menuOpen, setMenuOpen] = useState(false);

  const isNew = !ref;
  const sample = entry.tutorial && isNew;
  const opens = canOpen(row);
  const isMissing = access === 'not-found';
  // Only the browser store holds space that the author cannot free elsewhere.
  const removeLost =
    ref?.kind === 'browser' &&
    (access === 'unreadable' || access === 'incomplete')
      ? onRemoveClosed
      : undefined;
  const isShortcut =
    destination.kind === 'folder' ||
    (destination.kind === 'desktop' && isMissing);
  const isBusy = isOpening || isRemoving || isDisabled;

  const problem =
    accessText(entry) ??
    (error && actionErrorText(`Couldn't open ${name}`, error));
  const canRetry = Boolean(error) || !opens;
  const kept = created ?? entry.created;
  const locateProblem =
    locateError && actionErrorText(`Couldn't locate ${name}`, locateError);
  const removeProblem =
    removeError && actionErrorText(`Couldn't remove ${name}`, removeError);

  const hasMessage =
    problem || locateProblem || removeProblem || kept || refusal;

  const opened = timeText('Opened', entry.lastOpened);
  const createdTime = timeText('Created', entry.createdAt);
  const backup =
    destination.kind === 'browser' && !isNew
      ? backupText(entry.lastBackup)
      : undefined;
  const facts = sharesName
    ? sameNameContext(entry)
    : [remoteText(entry.remoteUrl)].filter((fact) => fact !== undefined);

  const menuItems = [
    isShortcut &&
      canLocate &&
      hasFolderProblem(row) && {
        label: 'Locate folder…',
        Icon: FolderSearch,
        run: onLocate,
      },
    onDownloadBackup &&
      canBackUp(row) && {
        label: 'Download backup',
        Icon: Download,
        run: onDownloadBackup,
      },
    isShortcut && {
      label: 'Remove from list',
      Icon: FolderMinus,
      danger: true,
      run: onForget,
    },
    !isShortcut &&
      onlyShortcut && {
        label: 'Remove from list',
        Icon: FolderMinus,
        danger: true,
        note: 'The project folder stays',
        run: onForget,
      },
    removeLost && {
      label: 'Remove from this browser…',
      Icon: Trash2,
      danger: true,
      run: removeLost,
    },
  ].filter((item) => item !== false && item !== undefined);

  const chooseItem = (run: () => void) => {
    // The menu gives focus back to its button first, so a dialog that opens next
    // returns focus there when it closes.
    afterMenu.current = run;
    setMenuOpen(false);
  };

  return (
    <>
      <ProjectLine
        sx={{
          gridTemplateColumns: {
            xs: 'minmax(0, 1fr) auto',
            md: sample ? layout.sampleColumns : 'minmax(0, 1fr) auto auto',
          },
          rowGap: 'var(--rc-gap)',
        }}
      >
        <Summary>
          <ProjectArt aria-hidden="true" data-sample={entry.tutorial || isNew}>
            {entry.tutorial || isNew ? (
              <BookOpen size={layout.artIcon} />
            ) : (
              <Folder size={layout.artIcon} />
            )}
          </ProjectArt>
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 0.75,
              minWidth: 0,
            }}
          >
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                maxWidth: '100%',
              }}
            >
              {opens ? (
                <ButtonBase
                  data-row-focus
                  aria-label={`Open ${name}`}
                  aria-describedby={`${id}-facts ${id}-times${sample ? ` ${id}-try` : ''}`}
                  // A disabled button would lose focus while its project opens.
                  aria-disabled={isBusy}
                  onClick={() => {
                    if (!isBusy) onOpen();
                  }}
                  sx={{
                    // The click area below covers the row, so it is placed against the row.
                    position: 'static',
                    typography: 'subtitle1',
                    fontWeight: 'var(--rc-heading-weight)',
                    ...layout.projectName,
                    color: 'var(--rc-heading)',
                    textAlign: 'left',
                    overflowWrap: 'anywhere',
                    cursor: isBusy ? 'default' : 'pointer',
                    '&::after': {
                      content: '""',
                      position: 'absolute',
                      inset: 0,
                      borderRadius: 'var(--rc-control-radius)',
                    },
                    '&.Mui-focusVisible': { outline: 'none' },
                    '&.Mui-focusVisible::after': {
                      outline: 'var(--rc-focus-width) solid var(--rc-focus)',
                      outlineOffset: 'calc(-1 * var(--rc-focus-width))',
                    },
                  }}
                >
                  {name}
                </ButtonBase>
              ) : (
                <Typography
                  component="span"
                  variant="subtitle1"
                  sx={{
                    fontWeight: 'var(--rc-heading-weight)',
                    ...layout.projectName,
                    color: 'var(--rc-heading)',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {name}
                </Typography>
              )}
              {entry.pinned && (
                <Box
                  component="span"
                  role="img"
                  aria-label="Pinned"
                  sx={{ display: 'flex', color: 'text.secondary' }}
                >
                  <Pin size={controlSizes.smallIcon} aria-hidden="true" />
                </Box>
              )}
            </Box>
            <Box
              id={`${id}-facts`}
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                columnGap: 1.5,
                rowGap: 0.5,
                maxWidth: '100%',
                typography: 'body2',
                ...layout.metadata,
                color: 'text.secondary',
                '& > *': { overflowWrap: 'anywhere', minWidth: 0 },
              }}
            >
              {entry.tutorial && !isNew && <span>Sample</span>}
              {entry.tutorial && isNew && (
                <>
                  <span>{sampleTitles}</span>
                  <span>{sampleCounts}</span>
                </>
              )}
              {sample && destination.kind === 'browser' ? (
                <Box
                  component="span"
                  sx={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 0.5,
                  }}
                >
                  <Globe size={controlSizes.smallIcon} aria-hidden="true" />
                  {chipText(entry)}
                </Box>
              ) : (
                <LocationChip entry={entry} sitesExpire={sitesExpire} />
              )}
              {destination.kind === 'browser' && (
                <span>{clearingText(sitesExpire)}</span>
              )}
              {backup && <span title={backup.full}>{backup.text}</span>}
              {facts.map((fact) => (
                <span key={fact}>{fact}</span>
              ))}
            </Box>
          </Box>
        </Summary>
        {sample && (
          <Typography
            id={`${id}-try`}
            variant="body2"
            sx={{
              gridColumn: { xs: '1 / -1', md: 2 },
              gridRow: { xs: 2, md: 1 },
            }}
          >
            Preview a lab and a quiz
          </Typography>
        )}
        {isNew && opens && !isOpening && (
          <Typography
            aria-hidden="true"
            color="primary"
            sx={layout.open}
            variant="body2"
            display="flex"
            alignItems="center"
            gap="var(--rc-gap)"
          >
            Open <ChevronRight size={controlSizes.smallIcon} />
          </Typography>
        )}
        <Box
          id={`${id}-times`}
          sx={{
            gridColumn: { xs: '1 / -1', md: 'auto' },
            gridRow: { xs: sample ? 3 : 2, md: 'auto' },
            '&:empty': { display: 'none' },
            display: 'flex',
            flexDirection: { xs: 'row', md: 'column' },
            flexWrap: 'wrap',
            columnGap: 1.5,
            alignItems: { md: 'flex-end' },
            typography: 'body2',
            color: 'text.secondary',
          }}
        >
          {isOpening ? (
            <span>Opening…</span>
          ) : (
            <>
              {opened && !isMissing && (
                <span title={opened.full}>{opened.text}</span>
              )}
              {createdTime && !sharesName && (
                <span title={createdTime.full}>{createdTime.text}</span>
              )}
            </>
          )}
        </Box>
        {menuItems.length > 0 && (
          <Box
            sx={{
              gridColumn: { xs: 2, md: 3 },
              gridRow: 1,
              position: 'relative',
            }}
          >
            <ToolButton
              Icon={Ellipsis}
              ref={optionsButton}
              data-row-focus={opens ? undefined : true}
              label={`Project options for ${name}`}
              aria-describedby={`${id}-facts`}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-controls={menuOpen ? `${id}-menu` : undefined}
              disabled={isBusy}
              onClick={() => setMenuOpen(true)}
            />
            <ActionMenu
              label={`Project options for ${name}`}
              id={`${id}-menu`}
              anchorEl={menuOpen ? optionsButton.current : null}
              onClose={() => setMenuOpen(false)}
              onExited={() => {
                const run = afterMenu.current;
                afterMenu.current = undefined;
                run?.();
              }}
              groups={[
                {
                  items: menuItems.map(
                    ({ label, note, run, Icon, danger }) => ({
                      id: label,
                      label,
                      detail: note,
                      Icon,
                      danger,
                      onSelect: () => chooseItem(run),
                    }),
                  ),
                },
              ]}
            />
          </Box>
        )}
      </ProjectLine>
      {hasMessage && !isOpening && (
        <Box
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 0.5,
            px: { xs: 1.5, sm: 'var(--rc-panel-pad)' },
            pb: 'var(--rc-row)',
            typography: 'body2',
          }}
        >
          {problem && (
            <Box
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                columnGap: 1,
              }}
            >
              <RowMessage action="open" isError={Boolean(error)}>
                {problem}
              </RowMessage>
              <Box
                sx={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  position: 'relative',
                }}
              >
                {canRetry && (
                  <Button
                    size="small"
                    aria-label={`Try again to open ${name}`}
                    disabled={isBusy}
                    onClick={onRetry}
                  >
                    Try again
                  </Button>
                )}
                {isMissing && (
                  <>
                    {canLocate && (
                      <Button
                        size="small"
                        aria-label={`Locate folder… for ${name}`}
                        disabled={isBusy}
                        onClick={onLocate}
                      >
                        Locate folder…
                      </Button>
                    )}
                    <Button
                      size="small"
                      aria-label={`Remove from list: ${name}`}
                      disabled={isBusy}
                      onClick={onForget}
                    >
                      Remove from list
                    </Button>
                  </>
                )}
                {removeLost && (
                  <Button
                    size="small"
                    aria-label={`Remove from this browser… ${name}`}
                    disabled={isBusy}
                    onClick={removeLost}
                  >
                    Remove from this browser…
                  </Button>
                )}
              </Box>
            </Box>
          )}
          {refusal && <Box sx={{ color: 'text.secondary' }}>{refusal}</Box>}
          {locateProblem && (
            <Box
              sx={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                columnGap: 1,
              }}
            >
              <RowMessage action="locate" isError>
                {locateProblem}
              </RowMessage>
              <Box sx={{ position: 'relative' }}>
                <Button
                  size="small"
                  aria-label={`Try again to locate ${name}`}
                  disabled={isBusy}
                  onClick={onLocate}
                >
                  Try again
                </Button>
              </Box>
            </Box>
          )}
          {removeProblem && (
            <Box sx={{ color: 'error.main', overflowWrap: 'anywhere' }}>
              {removeProblem}
            </Box>
          )}
          {kept && (
            <Box sx={{ color: 'text.secondary', overflowWrap: 'anywhere' }}>
              {created ? 'Stopped. ' : ''}
              {createdText(kept)}
            </Box>
          )}
        </Box>
      )}
    </>
  );
}
