import {
  ChangeEvent,
  KeyboardEvent,
  Ref,
  RefObject,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import { flushSync } from 'react-dom';
import {
  Alert,
  Box,
  Button,
  InputAdornment,
  Menu,
  MenuItem,
  Paper,
  Skeleton,
  styled,
  Typography,
} from '@mui/material';
import {
  CircleHelp,
  FolderOpen,
  GitBranch,
  PackageOpen,
  Plus,
  ChevronDown,
  ListOrdered,
  SearchX,
} from 'lucide-react';
import {
  DeleteDialog,
  EmptyState,
  SearchField,
  ToolButton,
  projectsLayout as layout,
  searchLayout,
  LiveStatusRegion,
  SearchBar,
  useLiveAnnouncer,
} from '@rapid-cmi5/ui';
import type {
  OpenTarget,
  ProjectHost,
  ProjectInfo,
  RecentEntry,
} from './projectHost';
import { ProjectLoadingOverlay } from './LoadingOverlay';
import { HelpTopic, ProjectHelpDialog } from './ProjectHelpDialog';
import {
  actionErrorText,
  createdText,
  hostNote,
  persistenceText,
} from './projectLocation';
import { ProjectPromptDialog } from './ProjectPromptDialog';
import { canBackUp, RecentProjectRow } from './RecentProjectRow';
import { ReducedMotionTheme } from './ReducedMotionTheme';
import {
  arrangeProjects,
  listedEntry,
  pickFolderKey,
  ProjectGroup,
  ProjectOrder,
  ProjectRow,
  ProjectSource,
  useRecentProjects,
} from './useRecentProjects';

const ProjectPage = styled('div')(({ theme }) => ({
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  overflow: 'auto',
  backgroundColor:
    theme.palette.mode === 'light' ? 'var(--rc-outline)' : 'var(--rc-canvas)',
  backgroundImage: layout.background,
  ...layout.placeholder,
  color: theme.palette.text.primary,
}));

const ProjectWrap = styled('section')({ ...layout.wrap, gap: layout.groupGap });
const ProjectActionsGrid = styled('div')({
  '& .MuiButton-root:not(.MuiButton-sizeSmall)': layout.actions,
  display: 'grid',
  gridAutoFlow: 'column',
  gap: searchLayout.gap,
  alignItems: 'start',
  ...layout.actionBreakpoints,
});
const ProjectGroupPanel = styled(Paper)(({ theme }) => ({
  borderRadius: layout.cardRadius,
  overflow: 'hidden',
  boxShadow: layout.shadow[theme.palette.mode],
  '& > h2': layout.heading,
}));
const Title = styled(Typography)(layout.title);
const Subtitle = styled(Typography)(layout.subtitle);

/** What the program that runs the screen can do. */
export type ProjectsEnvironment =
  | { kind: 'desktop' }
  | {
      kind: 'browser';
      canPickFolder: boolean;
      storageAvailable: boolean;
      /** Whether this browser deletes the data of sites that are not visited. */
      sitesExpire: boolean;
    };

/** What can be opened from outside the screen. */
export type RecentTarget = Exclude<OpenTarget, { kind: 'browser' }>;

export interface RecentProjectsControls {
  /**
   * Opens the target as its own button does, so its row tells how it goes.
   * @returns False when the screen does not list the target.
   */
  open: (target: RecentTarget) => boolean;
  /** Reads the lists again after a project was made outside the screen. */
  reload: () => void;
}

export interface RecentProjectsProps {
  /** Lets the page around the screen try an opening again. */
  controls?: Ref<RecentProjectsControls>;
  /** Keep the same object between renders, because a new one starts the screen again. */
  host: ProjectHost;
  environment: ProjectsEnvironment;
  onNewProject: () => void;
  onClone: () => void;
  /** Without it the screen has no Open backup button. */
  onOpenBackup?: () => void;
  /** Without it the screen offers no backup of a listed project. */
  onDownloadBackup?: (project: RecentEntry) => void;
  onOpened: (project: ProjectInfo) => void;
  desktopAppUrl: string;
  /** Whether the host can ask for the folder of a project again. */
  canLocate?: boolean;
  /** Whether the tutorial is listed before it exists. */
  offerTutorial?: boolean;
  /** Whether New project and Clone start with a folder that the author picks. */
  newProjectNeedsFolder?: boolean;
  /**
   * What another choice does while a project opens. A host whose calls cannot
   * be stopped refuses it.
   */
  whileOpening?: 'replace' | 'refuse';
  /** The system folder window owns the interaction until a folder is chosen. */
  choosingFolder?: boolean;
}

const stillOpening =
  'Another project is still being opened. Try again when that has ended.';

const listErrors: Record<ProjectSource, string> = {
  recent: "Couldn't read your recent projects. Your projects are not affected.",
  browser:
    "Couldn't read the projects kept in this browser. Your projects are not affected.",
  desktop:
    "Couldn't read your RapidCMI5 folder. Your projects are not affected.",
};

function countText(groups: ProjectGroup[]): string {
  const count = groups.reduce((sum, { rows }) => sum + rows.length, 0);
  if (count === 0) return 'No matching projects';
  return `${count} project${count === 1 ? '' : 's'} shown`;
}

function normalName({ entry }: ProjectRow): string {
  return entry.name.trim().toLowerCase();
}

/** The "/" key belongs to a field while the author types, and to a dialog or menu while one is open. */
function isKeyTaken({ target }: Event): boolean {
  const typing =
    target instanceof Element &&
    target.closest('input, textarea, select, [contenteditable]') !== null;
  return (
    typing || document.querySelector('[role="dialog"], [role="menu"]') !== null
  );
}

function ProjectActions({
  canSave,
  canStart,
  isOpening,
  canPickFolder,
  isLocked,
  isPicking,
  pickRefusal,
  pickProblem,
  pickWritten,
  newProjectRef,
  pickButtonRef,
  pickMessageRef,
  onNewProject,
  onPickFolder,
  onClone,
  onOpenBackup,
  onHelp,
}: {
  canSave: boolean;
  /** Whether a new project or a clone can start now. */
  canStart: boolean;
  /** Whether a project opens that nothing may replace. */
  isOpening: boolean;
  canPickFolder: boolean;
  isLocked: boolean;
  isPicking: boolean;
  /** Why the last choice of a folder was not taken. */
  pickRefusal?: string;
  /** Why the last folder could not be opened. */
  pickProblem?: string;
  /** What an open that was stopped had already written. */
  pickWritten?: string;
  newProjectRef: RefObject<HTMLButtonElement>;
  pickButtonRef: RefObject<HTMLButtonElement>;
  pickMessageRef: RefObject<HTMLDivElement>;
  onNewProject: () => void;
  onPickFolder: () => void;
  onClone: () => void;
  onOpenBackup?: () => void;
  onHelp: (topic: HelpTopic) => void;
}) {
  const isOff = isLocked || !canSave;
  const problemId = useId();
  const helpButton = (topic: HelpTopic, label: string) => (
    <ToolButton
      Icon={CircleHelp}
      label={`About ${label}`}
      onClick={() => onHelp(topic)}
    />
  );
  return (
    <ProjectActionsGrid>
      <Button
        ref={newProjectRef}
        variant="contained"
        disableElevation
        startIcon={<Plus size={layout.actionIcon} aria-hidden="true" />}
        disabled={isOff || !canStart}
        onClick={onNewProject}
      >
        New project
      </Button>
      <Box>
        <Box sx={{ display: 'flex' }}>
          <Button
            ref={pickButtonRef}
            variant="outlined"
            startIcon={
              <FolderOpen size={layout.actionIcon} aria-hidden="true" />
            }
            aria-disabled={isPicking}
            aria-describedby={pickProblem ? problemId : undefined}
            disabled={isLocked || !canPickFolder}
            onClick={onPickFolder}
          >
            {isPicking ? 'Opening…' : 'Open folder'}
          </Button>
          {helpButton('open', 'Open folder')}
        </Box>
        {!canPickFolder && (
          <Typography component="div" variant="body2" color="text.secondary">
            Needs Chrome or Edge on a computer
          </Typography>
        )}
        {(pickProblem || pickWritten || pickRefusal) && (
          // The message wraps at the width of its button instead of widening it.
          <Box sx={{ width: 0, minWidth: '100%', pt: 0.5 }}>
            {pickProblem && (
              <>
                <Typography
                  ref={pickMessageRef}
                  data-pick-message
                  id={problemId}
                  component="div"
                  variant="body2"
                  color="error"
                  tabIndex={-1}
                  sx={{
                    overflowWrap: 'anywhere',
                    '&:focus': {
                      outline: 'var(--rc-focus-width) solid var(--rc-focus)',
                    },
                  }}
                >
                  {pickProblem}
                </Typography>
                <Button
                  size="small"
                  disabled={isLocked}
                  onClick={() => {
                    // This button leaves at once, so the one above takes the focus.
                    pickButtonRef.current?.focus();
                    onPickFolder();
                  }}
                >
                  Try again
                </Button>
              </>
            )}
            {pickRefusal && (
              <Typography
                component="div"
                variant="body2"
                color="text.secondary"
              >
                {pickRefusal}
              </Typography>
            )}
            {pickWritten && (
              <Typography
                component="div"
                variant="body2"
                color="text.secondary"
                sx={{ overflowWrap: 'anywhere' }}
              >
                {pickWritten}
              </Typography>
            )}
          </Box>
        )}
      </Box>
      <Box sx={{ display: 'flex' }}>
        <Button
          variant="outlined"
          startIcon={<GitBranch size={layout.actionIcon} aria-hidden="true" />}
          disabled={isOff || !canStart}
          onClick={onClone}
        >
          Clone
        </Button>
        {helpButton('clone', 'Clone')}
      </Box>
      {onOpenBackup && (
        <Button
          variant="outlined"
          startIcon={
            <PackageOpen size={layout.actionIcon} aria-hidden="true" />
          }
          disabled={isOff || isOpening}
          onClick={onOpenBackup}
        >
          Open backup
        </Button>
      )}
    </ProjectActionsGrid>
  );
}

/** Warns that the browser storage fills up and leads to a backup of one of its projects. */
function StorageWarning({
  projects,
  onDownloadBackup,
}: {
  projects: RecentEntry[];
  onDownloadBackup?: (project: RecentEntry) => void;
}) {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const isMenu = projects.length > 1;
  return (
    <Alert
      severity="warning"
      action={
        onDownloadBackup &&
        projects.length > 0 && (
          <Button
            color="inherit"
            size="small"
            aria-haspopup={isMenu ? 'menu' : undefined}
            aria-expanded={isMenu ? anchor !== null : undefined}
            onClick={({ currentTarget }) =>
              isMenu ? setAnchor(currentTarget) : onDownloadBackup(projects[0])
            }
          >
            Download backup
          </Button>
        )
      }
    >
      This browser&apos;s storage is almost full.
      <Menu
        anchorEl={anchor}
        open={anchor !== null}
        onClose={() => setAnchor(null)}
        MenuListProps={{ 'aria-label': 'Download backup of' }}
      >
        {projects.map((project, index) => (
          <MenuItem
            key={index}
            onClick={() => {
              setAnchor(null);
              onDownloadBackup?.(project);
            }}
          >
            {project.name}
          </MenuItem>
        ))}
      </Menu>
    </Alert>
  );
}

function RecentProjectsScreen({
  controls,
  host,
  environment,
  onNewProject,
  onClone,
  onOpenBackup,
  onDownloadBackup,
  onOpened,
  desktopAppUrl,
  canLocate = true,
  offerTutorial = true,
  newProjectNeedsFolder = false,
  whileOpening = 'replace',
  choosingFolder = false,
}: RecentProjectsProps) {
  const projects = useRecentProjects({
    host,
    environment: environment.kind,
    onOpened,
    offerTutorial,
    whileOpening,
  });
  const { rows, failure, refused, status } = projects;
  const { ref: announceRef, announce } = useLiveAnnouncer();
  const [typed, setTyped] = useState('');
  const [order, setOrder] = useState<ProjectOrder>('recent');
  const [help, setHelp] = useState<HelpTopic>();
  const [rowToDelete, setRowToDelete] = useState<ProjectRow>();

  const title = useRef<HTMLHeadingElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const newProject = useRef<HTMLButtonElement>(null);
  const pickButton = useRef<HTMLButtonElement>(null);
  const pickMessage = useRef<HTMLDivElement>(null);
  const items = useRef(new Map<string, HTMLLIElement>());
  const id = useId();

  const isBrowser = environment.kind === 'browser';
  const canPickFolder = !isBrowser || environment.canPickFolder;
  const storageAvailable = !isBrowser || environment.storageAvailable;
  const sitesExpire = isBrowser && environment.sitesExpire;
  const canSave = canPickFolder || storageAvailable;
  const canCreate = canSave && (canPickFolder || !newProjectNeedsFolder);
  const canTryTutorial = offerTutorial && storageAvailable;
  const isLocked = projects.creatingTutorial;
  // While an open cannot be replaced, nothing else starts.
  const isOpening =
    whileOpening === 'refuse' && projects.openingKey !== undefined;

  const hasProjects = rows.some(({ ref }) => ref);
  // Removing the last project brings the tutorial back into view.
  useEffect(() => {
    if (!hasProjects) setTyped('');
  }, [hasProjects]);
  const canSearch = rows.length > 0 && canSave;
  const query = canSearch ? typed : '';
  const groups = useMemo(
    () => arrangeProjects(rows, query, order),
    [order, query, rows],
  );
  const shown = groups.flatMap((group) => group.rows);
  const nameCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      counts.set(normalName(row), (counts.get(normalName(row)) ?? 0) + 1);
    }
    return counts;
  }, [rows]);

  // A search can hide the row of a project that fails, so its reason moves above
  // the results until the row is shown again.
  const [missed, setMissed] = useState<typeof failure>();
  if (missed && shown.some(({ key }) => key === missed.key)) {
    setMissed(undefined);
  }
  const missedRow = missed && rows.find(({ key }) => key === missed.key);
  const missedError =
    missed &&
    (missed.action === 'open' ? projects.errors : projects.locateErrors)[
      missed.key
    ];
  const missedText =
    missedRow &&
    missedError &&
    actionErrorText(
      `Couldn't ${missed.action} ${missedRow.entry.name}`,
      missedError,
    );

  const isLoading = status === 'loading';
  const failedSources = projects.failedSources.filter(
    // The banner already says that the browser storage cannot be used.
    (source) => source !== 'browser' || storageAvailable,
  );
  const isEmpty = !isLoading && !hasProjects && failedSources.length === 0;

  useEffect(() => title.current?.focus(), []);

  useEffect(() => {
    const focusSearch = (event: globalThis.KeyboardEvent) => {
      if (
        event.key !== '/' ||
        event.defaultPrevented ||
        event.isComposing ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !search.current ||
        isKeyTaken(event)
      ) {
        return;
      }
      event.preventDefault();
      search.current.focus();
      search.current.select();
    };
    document.addEventListener('keydown', focusSearch);
    return () => document.removeEventListener('keydown', focusSearch);
  }, []);

  const firstVisitText = canCreate
    ? canTryTutorial
      ? 'Start a blank project or open a sample to try the editor.'
      : 'Start a new project with a course, a lesson and a blank slide.'
    : canTryTutorial
      ? 'Try the tutorial'
      : 'No projects yet';
  const loadedText = isLoading
    ? undefined
    : isEmpty
      ? canCreate
        ? 'Create your first project'
        : firstVisitText
      : failedSources.length > 0
        ? listErrors[failedSources[0]]
        : countText(groups);
  const latestLoadedText = useRef(loadedText);
  useEffect(() => {
    latestLoadedText.current = loadedText;
  });
  useEffect(() => {
    if (!isLoading && latestLoadedText.current) {
      announce(latestLoadedText.current);
    }
  }, [announce, isLoading]);

  const focusMessage = useCallback(
    ({ key, action }: NonNullable<typeof failure>) =>
      items.current
        .get(key)
        ?.querySelector<HTMLElement>(`[data-row-message="${action}"]`)
        ?.focus(),
    [],
  );
  useEffect(() => {
    if (!failure) return;
    if (failure.key === pickFolderKey) pickMessage.current?.focus();
    else if (items.current.has(failure.key)) focusMessage(failure);
    else setMissed(failure);
  }, [failure, focusMessage]);

  useEffect(() => {
    if (missedText) announce(missedText);
  }, [announce, missedText]);

  useEffect(() => {
    if (refused) announce(stillOpening);
  }, [announce, refused]);

  const changeQuery = (next: string) => {
    setTyped(next);
    announce(countText(arrangeProjects(rows, next, order)));
  };

  const clearSearch = () => {
    changeQuery('');
    search.current?.focus();
  };

  const showMissed = () => {
    if (!missed) return;
    // The row has to be there before its message can take the focus.
    flushSync(() => changeQuery(''));
    focusMessage(missed);
  };

  const isRowDisabled = ({ entry }: ProjectRow) =>
    isLocked || (entry.destination.kind === 'browser' && !storageAvailable);

  const openRow = (row: ProjectRow) => {
    // A blocking wait announces its name when it takes focus.
    if (whileOpening === 'replace') announce(`Opening ${row.entry.name}`);
    projects.open(row);
  };

  useImperativeHandle(controls, () => ({
    open: (target) => {
      if (target.kind === 'pick-folder') {
        projects.pickFolder();
        return true;
      }
      const row = rows.find(({ ref }) =>
        target.kind === 'tutorial'
          ? !ref
          : ref?.kind === 'shortcut' && ref.id === target.id,
      );
      if (row) openRow(row);
      return row !== undefined;
    },
    reload: projects.reload,
  }));

  // The buttons that start these actions leave or turn off at once, so the row
  // itself keeps the focus until there is something to say.
  const focusRow = ({ key }: ProjectRow) => items.current.get(key)?.focus();

  const onSearchKey = (event: KeyboardEvent) => {
    // The key that ends an input method composition does not act on the list.
    if (event.nativeEvent.isComposing || event.target !== search.current) {
      return;
    }
    if (event.key === 'Escape' && query) {
      event.stopPropagation();
      changeQuery('');
    }
    if (event.key === 'Enter') {
      event.preventDefault();
      // A project that cannot be opened is tried again, as its own button does. The
      // first match is never passed over because something still runs on it.
      const first = shown.find((row) => !isRowDisabled(row));
      if (
        first &&
        projects.openingKey !== first.key &&
        !projects.removing.has(first.key)
      ) {
        openRow(first);
      }
    }
  };

  // A removal can end long after it began, so its end reads what is shown then.
  const latest = useRef({ shown, rowToDelete, query });
  useEffect(() => {
    latest.current = { shown, rowToDelete, query };
  });

  const afterRemoval = (row: ProjectRow, searched: string, kind: string) => {
    if (kind === 'failed') announce(`Couldn't remove ${row.entry.name}`);
    if (kind !== 'done') return;
    const { shown: listed, rowToDelete: asked, query: now } = latest.current;
    const stayed =
      asked?.key === row.key ||
      items.current.get(row.key)?.contains(document.activeElement);
    const next = listed[listed.findIndex(({ key }) => key === row.key) + 1];
    setRowToDelete((shownRow) =>
      shownRow?.key === row.key ? undefined : shownRow,
    );
    announce(`${row.entry.name} removed`);
    // The search did its work when its only match is gone. A newer one stays.
    if (searched === now && listed.every(({ key }) => key === row.key)) {
      setTyped('');
    }
    if (!stayed) return;
    const target =
      next &&
      items.current
        .get(next.key)
        ?.querySelector<HTMLElement>('[data-row-focus], button');
    (target ?? newProject.current)?.focus();
  };

  /** Another way to start replaces the project that is opening. */
  const instead = (begin: () => void) => () => {
    projects.stop();
    begin();
  };

  const pickError = projects.errors[pickFolderKey];
  const pickCreated = projects.written[pickFolderKey];
  const browserProjects = rows
    .filter((row) => canBackUp(row) && row.ref?.kind === 'browser')
    .map(listedEntry)
    .filter((entry) => entry !== undefined);
  const { health } = projects;
  const deleteError = rowToDelete && projects.removeErrors[rowToDelete.key];

  return (
    <ProjectPage>
      <ProjectWrap
        aria-labelledby={`${id}-title`}
        sx={{
          display: 'flex',
          flexDirection: 'column',
          boxSizing: 'border-box',
          mx: 'auto',
        }}
      >
        <LiveStatusRegion announceRef={announceRef} />
        <Box
          sx={{
            display: 'flex',
            flexDirection: { xs: 'column', md: 'row' },
            alignItems: { xs: 'stretch', md: 'center' },
            justifyContent: 'space-between',
            gap: 'var(--rc-page-pad)',
            mb: 'var(--rc-gap)',
          }}
        >
          <Box>
            <Title
              ref={title}
              id={`${id}-title`}
              variant="h1"
              tabIndex={-1}
              sx={{ outline: 'none' }}
            >
              Recent projects
            </Title>
            {canSave && (
              <Subtitle color="text.secondary">
                {isEmpty
                  ? firstVisitText
                  : canCreate
                    ? 'Pick up where you left off or start a new project.'
                    : 'Pick up where you left off.'}
              </Subtitle>
            )}
          </Box>
          <ProjectActions
            key="actions"
            canSave={canSave}
            canStart={!isOpening && canCreate}
            isOpening={isOpening}
            canPickFolder={canPickFolder}
            isLocked={isLocked}
            isPicking={projects.openingKey === pickFolderKey}
            pickRefusal={
              refused?.key === pickFolderKey ? stillOpening : undefined
            }
            pickProblem={
              pickError &&
              actionErrorText(
                `Couldn't open ${pickError.folderName ?? 'the folder'}`,
                pickError,
              )
            }
            pickWritten={pickCreated && `Stopped. ${createdText(pickCreated)}`}
            newProjectRef={newProject}
            pickButtonRef={pickButton}
            pickMessageRef={pickMessage}
            onNewProject={instead(onNewProject)}
            onPickFolder={projects.pickFolder}
            onClone={instead(onClone)}
            onOpenBackup={onOpenBackup && instead(onOpenBackup)}
            onHelp={setHelp}
          />
        </Box>

        {!canSave && (
          <Alert
            severity="warning"
            action={
              <Button
                color="inherit"
                size="small"
                href={desktopAppUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                Get the desktop app
              </Button>
            }
          >
            This browser can&apos;t save projects. Use the desktop app or Chrome
            or Edge.
          </Alert>
        )}
        {canSave && !storageAvailable && (
          <Alert severity="warning">Browser storage is unavailable.</Alert>
        )}

        {failedSources.length > 0 && (
          <Alert
            severity="error"
            action={
              <Button
                color="inherit"
                size="small"
                onClick={() => {
                  title.current?.focus();
                  projects.reload();
                }}
              >
                Try again
              </Button>
            }
          >
            {failedSources.map((source) => (
              <div key={source}>{listErrors[source]}</div>
            ))}
          </Alert>
        )}

        {isLoading && (
          <Box
            role="group"
            aria-label="Loading projects"
            aria-busy="true"
            sx={{
              display: 'flex',
              flexDirection: 'column',
              gap: 'var(--rc-gap)',
            }}
          >
            {['first', 'second', 'third'].map((key) => (
              <Skeleton key={key} variant="rounded" sx={{ maxWidth: 'none' }}>
                <Box sx={{ p: 'var(--rc-panel-pad)' }}>
                  <Typography variant="subtitle1">Project</Typography>
                  <Typography variant="body2">Location</Typography>
                </Box>
              </Skeleton>
            ))}
          </Box>
        )}

        {canSearch && (
          <Box
            role="search"
            onKeyDown={onSearchKey}
            sx={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'flex-start',
              gap: 'var(--rc-gap)',
              '& > :first-of-type': {
                flex: '1 1 0',
                minWidth: 'min(100%, 12rem)',
              },
            }}
          >
            <SearchBar
              fullWidth
              searchQuery={query}
              isDisabled={false}
              shortcut="/"
              inputLabel="Search projects"
              placeholder="Search projects, folders or remotes"
              inputRef={search}
              handleSearchChange={(
                event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>,
              ) => changeQuery(event.target.value)}
              handleClearSearch={clearSearch}
            />
            <SearchField
              select
              size="small"
              id={`${id}-order`}
              slotProps={{
                select: {
                  IconComponent: ChevronDown,
                  inputProps: { 'aria-label': 'Order projects' },
                },
                input: {
                  startAdornment: (
                    <InputAdornment position="start">
                      <ListOrdered
                        size={searchLayout.icon}
                        aria-hidden="true"
                      />
                    </InputAdornment>
                  ),
                },
              }}
              sx={{
                width: searchLayout.orderWidth,
                '& .MuiSelect-icon': {
                  width: searchLayout.icon,
                  height: searchLayout.icon,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  '&.MuiSelect-iconOpen': {
                    transform: 'translateY(-50%) rotate(180deg)',
                  },
                },
              }}
              value={order}
              onChange={({ target }) =>
                setOrder(target.value === 'name' ? 'name' : 'recent')
              }
            >
              <MenuItem value="recent">Recent</MenuItem>
              <MenuItem value="name">Name A–Z</MenuItem>
            </SearchField>
          </Box>
        )}

        {missedText && (
          <Alert
            // The live region above already reads this text out.
            role="group"
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={showMissed}>
                Show {missedRow.entry.name}
              </Button>
            }
          >
            {missedText}
          </Alert>
        )}

        {canSearch && shown.length === 0 && (
          <ProjectGroupPanel variant="outlined">
            <EmptyState
              Icon={SearchX}
              title="No matching projects"
              hint="Try a different project name, folder or remote."
              action={<Button onClick={clearSearch}>Clear search</Button>}
            />
          </ProjectGroupPanel>
        )}

        {canSave &&
          groups.map((group) => (
            <ProjectGroupPanel key={group.id} variant="outlined">
              <Typography
                id={`${id}-${group.id}`}
                variant="h2"
                color="text.secondary"
                sx={group.id === 'sample' ? layout.sampleHeading : undefined}
              >
                <span>{group.title}</span>
                {group.id === 'sample' && (
                  <Box
                    component="span"
                    aria-hidden="true"
                    sx={{ display: { xs: 'none', md: 'block' } }}
                  >
                    What to try
                  </Box>
                )}
              </Typography>
              <Box
                component="ul"
                aria-labelledby={`${id}-${group.id}`}
                sx={{ listStyle: 'none', m: 0, p: 0 }}
              >
                {group.rows.map((row) => {
                  const listed = listedEntry(row);
                  return (
                    <Box
                      key={row.key}
                      component="li"
                      tabIndex={-1}
                      ref={(item: HTMLLIElement | null) => {
                        if (item) items.current.set(row.key, item);
                        else items.current.delete(row.key);
                      }}
                      sx={{
                        position: 'relative',
                        borderTop: 1,
                        borderColor: 'divider',
                        '&:hover': { bgcolor: 'action.hover' },
                        '&:focus': { outline: 'none' },
                        '&:focus-visible': {
                          outline:
                            'var(--rc-focus-width) solid var(--rc-focus)',
                          outlineOffset: 'calc(-1 * var(--rc-focus-width))',
                        },
                      }}
                    >
                      <RecentProjectRow
                        row={row}
                        sharesName={(nameCounts.get(normalName(row)) ?? 0) > 1}
                        sitesExpire={sitesExpire}
                        isOpening={projects.openingKey === row.key}
                        isDisabled={isRowDisabled(row)}
                        isRemoving={projects.removing.has(row.key)}
                        canLocate={canLocate && canPickFolder}
                        refusal={
                          refused?.key === row.key ? stillOpening : undefined
                        }
                        error={projects.errors[row.key]}
                        locateError={projects.locateErrors[row.key]}
                        removeError={projects.removeErrors[row.key]}
                        created={projects.written[row.key]}
                        onOpen={() => openRow(row)}
                        onRetry={() => {
                          focusRow(row);
                          openRow(row);
                        }}
                        onLocate={() => {
                          focusRow(row);
                          projects.locate(row);
                        }}
                        onForget={() => {
                          focusRow(row);
                          projects.forget(row, (kind) =>
                            afterRemoval(row, query, kind),
                          );
                        }}
                        onRemoveClosed={
                          host.removeClosed && (() => setRowToDelete(row))
                        }
                        onDownloadBackup={
                          onDownloadBackup &&
                          listed &&
                          (() => onDownloadBackup(listed))
                        }
                      />
                    </Box>
                  );
                })}
              </Box>
            </ProjectGroupPanel>
          ))}

        {canSave &&
          health &&
          health !== 'unknown' &&
          health.level === 'warn' && (
            <StorageWarning
              projects={browserProjects}
              onDownloadBackup={onDownloadBackup}
            />
          )}
        {canSave && (
          <Typography component="div" variant="body2" color="text.secondary">
            <div>{hostNote(environment.kind)}</div>
            {health && (
              <div>
                {health === 'unknown'
                  ? "Couldn't check whether this browser keeps your projects. Keep a backup or use a folder."
                  : persistenceText(health)}
              </div>
            )}
          </Typography>
        )}
      </ProjectWrap>

      {isOpening && !choosingFolder && !projects.prompt && (
        <ProjectLoadingOverlay
          projectName={
            rows.find((row) => row.key === projects.openingKey)?.entry.name
          }
        />
      )}
      {projects.prompt && (
        <ProjectPromptDialog
          prompt={projects.prompt}
          onAnswer={projects.answer}
        />
      )}
      {help && (
        <ProjectHelpDialog topic={help} onClose={() => setHelp(undefined)} />
      )}
      {rowToDelete && (
        <DeleteDialog
          confirmOpen
          closeConfirm={() => setRowToDelete(undefined)}
          objectType="project from this browser"
          confirmWord={rowToDelete.entry.name}
          itemLabel={`${rowToDelete.entry.name}, with its courses, files, Git history, recovery drafts, earlier versions and backup date`}
          isDeleting={projects.removing.has(rowToDelete.key)}
          error={
            deleteError &&
            actionErrorText(
              `Couldn't remove ${rowToDelete.entry.name}`,
              deleteError,
            )
          }
          onConfirm={() => {
            projects.removeClosed(rowToDelete, rowToDelete.entry.name, (kind) =>
              afterRemoval(rowToDelete, query, kind),
            );
          }}
        />
      )}
    </ProjectPage>
  );
}

/**
 * The first screen of the app. It lists the author's projects and leads to a
 * new one. The header above it belongs to the app. Everything that opens or
 * changes a project goes through the host.
 */
export function RecentProjects(props: RecentProjectsProps) {
  const { host } = props;
  // Another host starts a new screen, so nothing of the previous one carries over.
  const [run, setRun] = useState({ host, key: 0 });
  if (run.host !== host) setRun({ host, key: run.key + 1 });
  return (
    <ReducedMotionTheme>
      <RecentProjectsScreen key={run.key} {...props} />
    </ReducedMotionTheme>
  );
}
