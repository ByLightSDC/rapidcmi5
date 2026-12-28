import {
  Alert,
  Box,
  Button,
  Collapse,
  Link,
  List,
  ListItem,
  Stack,
  Typography,
} from '@mui/material';
import { modal } from '@rapid-cmi5/ui';
import {
  ArrowUpDown,
  BookOpen,
  ChevronDown,
  ChevronRight,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { useDispatch, useSelector } from 'react-redux';
import { errorMessage } from '../../services/git/gitErrors';
import type {
  ChangeKind,
  ChangeRow,
  ProjectChanges,
  SlideText,
} from '../../services/git/projectChanges';
import type { Fact, ProjectFacts } from '../../services/git/projectFacts';
import {
  openMergeMessage,
  olderMergeMessage,
} from '../../services/git/pullMessages';
import { fsType } from '../../services/storage/repository';
import { ViewModeEnum } from '../../state/dialogs/CourseBuilderTypes';
import { useRC5Prompts } from '../../state/dialogs/useRC5Prompts';
import { GitContext } from '../../state/session/GitContext';
import {
  changeViewMode,
  setOpeningSlide,
} from '../../state/store/courseBuilderReducer';
import type { RootState } from '../../state/store/store';
import { PullReview } from './PullReview';
import { SlideComparison } from './SlideComparison';

const changeNames: Record<ChangeKind, string> = {
  added: 'Added',
  edited: 'Edited',
  removed: 'Removed',
  renamed: 'Renamed',
  moved: 'Moved',
  order: 'Order changed',
};

const kindNames: Record<ChangeRow['kind'], string> = {
  course: 'Course',
  block: 'Block',
  lesson: 'Lesson',
  slide: '',
  file: '',
};

const time = (at: number) =>
  new Date(at).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
const count = (number: number, name: string) =>
  `${number} ${name}${number === 1 ? '' : 's'}`;

/** A button that keeps the focus while it is off, so the author keeps the place. */
function Action({
  isOff,
  onClick,
  children,
}: {
  isOff: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      variant="outlined"
      size="small"
      aria-disabled={isOff}
      onClick={isOff ? undefined : onClick}
      sx={isOff ? { opacity: 0.5, cursor: 'default' } : undefined}
    >
      {children}
    </Button>
  );
}

function RowIcon({ row }: { row: ChangeRow }) {
  const { changes, kind } = row;
  const Icon = changes.includes('removed')
    ? Trash2
    : changes.includes('added')
      ? Plus
      : kind !== 'slide' && kind !== 'file'
        ? BookOpen
        : changes.includes('edited') || changes.includes('renamed')
          ? Pencil
          : ArrowUpDown;
  return <Icon size={16} aria-hidden style={{ flexShrink: 0 }} />;
}

interface RowProps {
  row: ChangeRow;
  commit: string | null;
  /** Counts the reads, because a current picture can change under its name. */
  revision: number;
  onOpenSlide?: () => void;
}

function Row({ row, commit, revision, onOpenSlide }: RowProps) {
  const [isOpen, setIsOpen] = useState(false);
  const detailsId = useId();
  const { readVersion } = useContext(GitContext);
  const Chevron = isOpen ? ChevronDown : ChevronRight;
  const facts = [
    row.oldTitle && `Its earlier name is “${row.oldTitle}”.`,
    row.from && `It comes from “${row.from}”.`,
    row.settings && `Changed settings: ${row.settings.join(', ')}.`,
    row.kind !== 'file' && row.path,
  ].filter(Boolean);
  const side = (
    label: string,
    version: string,
    slide: ChangeRow['before'],
  ) => ({
    label,
    slide: slide && { ...slide, version },
  });
  const head = (
    <>
      <RowIcon row={row} />
      <Typography
        component="span"
        sx={{ flex: 1, fontWeight: 600, overflowWrap: 'anywhere' }}
      >
        {row.title}
      </Typography>
      <Typography component="span" variant="body2" color="text.secondary">
        {[
          kindNames[row.kind],
          row.changes.map((c) => changeNames[c]).join(', '),
        ]
          .filter(Boolean)
          .join(' · ')}
      </Typography>
    </>
  );
  const rowSx = {
    width: '100%',
    gap: 1.5,
    paddingX: 1.5,
    paddingY: 1,
    justifyContent: 'flex-start',
    textAlign: 'left',
    textTransform: 'none',
  } as const;
  return (
    <ListItem
      disablePadding
      divider
      sx={{ flexDirection: 'column', alignItems: 'stretch' }}
    >
      {row.kind === 'file' ? (
        <Stack direction="row" alignItems="center" sx={rowSx}>
          {head}
        </Stack>
      ) : (
        <Button
          color="inherit"
          aria-expanded={isOpen}
          aria-controls={isOpen ? detailsId : undefined}
          onClick={() => setIsOpen(!isOpen)}
          sx={rowSx}
        >
          {head}
          <Chevron size={16} aria-hidden style={{ flexShrink: 0 }} />
        </Button>
      )}
      <Collapse in={isOpen} unmountOnExit>
        <Stack id={detailsId} spacing={1} sx={{ padding: 1.5 }}>
          {facts.map((fact) => (
            <Typography
              key={String(fact)}
              variant="body2"
              sx={{ overflowWrap: 'anywhere' }}
            >
              {fact}
            </Typography>
          ))}
          {onOpenSlide && (
            <Box>
              <Button size="small" onClick={onOpenSlide}>
                Open slide
              </Button>
            </Box>
          )}
          {row.kind === 'slide' && (
            <SlideComparison
              key={revision}
              left={side('Before', commit ?? '', row.before)}
              right={side('Current', 'current', row.after)}
              readFile={readVersion}
            />
          )}
        </Stack>
      </Collapse>
    </ListItem>
  );
}

function FactLine({ name, children }: { name: string; children: ReactNode }) {
  return (
    <Stack direction="row" spacing={1} sx={{ flexWrap: 'wrap' }}>
      <Typography component="dt" variant="body2" color="text.secondary">
        {name}
      </Typography>
      <Typography component="dd" variant="body2" sx={{ margin: 0 }}>
        {children}
      </Typography>
    </Stack>
  );
}

const notKnown = ({
  code,
  reason,
}: Extract<Fact<never>, { kind: 'unknown' }>) =>
  code === 'notChecked' ? 'Not checked yet' : `Couldn't check. ${reason}`;

function Facts({ facts }: { facts: ProjectFacts }) {
  const { promptGitConfig } = useRC5Prompts();
  const { unsaved, saved, committed, remote, unpushed, pushed } = facts;
  const tell = <T,>(fact: Fact<T>, text: (value: T) => string) =>
    fact.kind === 'known' ? text(fact.value) : notKnown(fact);
  const isPushUnconfirmed =
    unpushed.kind === 'unknown' && unpushed.code === 'noPushConfirmed';
  const hasNoRemote = remote.kind === 'known' && !remote.value;
  return (
    <Stack component="dl" spacing={0.5} sx={{ margin: 0 }}>
      <FactLine name="Unsaved">
        {tell(unsaved, (value) =>
          value ? 'The editor has unsaved changes' : 'No unsaved changes',
        )}
      </FactLine>
      <FactLine name="Last course save">
        {saved.kind === 'known'
          ? `${saved.value.project}, ${saved.value.storage === 'browser' ? 'in this browser' : 'on this computer'}, ${time(saved.at)}`
          : saved.reason}
      </FactLine>
      <FactLine name="Commits">
        {committed.kind === 'known' && !committed.value
          ? 'No commit yet'
          : isPushUnconfirmed
            ? 'No push confirmed yet'
            : hasNoRemote
              ? 'On this copy of the project only'
              : tell(unpushed, (value) =>
                  value
                    ? `${count(value, 'commit')} not pushed`
                    : 'No commits ahead of the last known remote branch',
                )}
      </FactLine>
      <FactLine name="Remote">
        {hasNoRemote ? (
          <>
            No remote.{' '}
            <Link component="button" type="button" onClick={promptGitConfig}>
              Open project settings
            </Link>
          </>
        ) : isPushUnconfirmed ? (
          'No push confirmed yet'
        ) : pushed.kind === 'known' ? (
          `${pushed.value ? 'Has every commit' : 'Does not have every commit'}, as of ${time(pushed.at)}`
        ) : (
          notKnown(pushed)
        )}
      </FactLine>
    </Stack>
  );
}

/** Shows what changed since the last commit, by course, lesson and slide. */
export function ChangesScreen() {
  const dispatch = useDispatch();
  const {
    canPush,
    currentRepo,
    handleReadStatus,
    hasOlderMerge,
    isElectron,
    isFsLoaded,
    isInMerge,
    isRepoConnectedToRemote,
    pullReview,
    readChanges,
    readProjectFacts,
    storageEnd,
  } = useContext(GitContext);
  const { promptChangeCourse, promptCommit, promptPull, promptPush } =
    useRC5Prompts();
  const isDialogOpen = !!useSelector(modal).type;
  const fileSystem = useSelector(
    (state: RootState) => state.repoManager.fileSystemType,
  );
  const endedActions = useSelector(
    (state: RootState) => state.repoManager.endedActions,
  );
  const isOpeningSlide = useSelector(
    (state: RootState) => !!state.courseBuilder.openingSlide,
  );
  const [facts, setFacts] = useState<ProjectFacts | null>(null);
  const [result, setResult] = useState<ProjectChanges | null>(null);
  const [error, setError] = useState('');
  const [isReading, setIsReading] = useState(true);
  const [compared, setCompared] = useState(0);
  const [revision, setRevision] = useState(0);
  const request = useRef(0);
  // The number of ended actions that the last finished read has seen.
  const finishedRead = useRef<number | null>(null);
  const readers = {
    endedActions,
    handleReadStatus,
    readChanges,
    readProjectFacts,
  };
  const latest = useRef(readers);
  latest.current = readers;

  const read = useCallback(async () => {
    const id = ++request.current;
    const isWanted = () => id === request.current;
    const actions = latest.current.endedActions;
    finishedRead.current = null;
    setIsReading(true);
    setCompared(0);
    setError('');
    try {
      try {
        await latest.current.handleReadStatus();
      } finally {
        // The check for unsaved text can flush an edit, so it never runs while rendering.
        if (isWanted()) setFacts(latest.current.readProjectFacts());
      }
      if (!isWanted()) return;
      const changes = await latest.current.readChanges((count) => {
        if (!isWanted()) throw new Error('Nobody waits for the comparison.');
        // Each new number draws the screen again, so most are left out.
        setCompared(count - (count % 50));
      });
      if (!isWanted()) return;
      setResult(changes);
      setRevision(id);
    } catch (reason) {
      if (!isWanted()) return;
      // Rows from before a failed read could be wrong by now.
      setResult(null);
      setError(errorMessage(reason));
    } finally {
      if (isWanted()) {
        finishedRead.current = actions;
        setIsReading(false);
      }
    }
  }, []);

  const dropRead = useCallback(() => {
    request.current++;
  }, []);

  useEffect(() => {
    finishedRead.current = null;
    setResult(null);
    setFacts(null);
  }, [currentRepo]);

  // A dialog or another project is a new choice, so no slide opens over it.
  useEffect(() => {
    dispatch(setOpeningSlide(undefined));
  }, [currentRepo, dispatch]);
  useEffect(() => {
    if (isDialogOpen) dispatch(setOpeningSlide(undefined));
  }, [dispatch, isDialogOpen]);

  // Comparing a large project takes long, so it is done again only after an
  // action of the app. A dialog that was cancelled is none.
  useEffect(() => {
    if (!isDialogOpen && finishedRead.current !== endedActions)
      read().catch((reason: unknown) => setError(errorMessage(reason)));
    return dropRead;
  }, [currentRepo, dropRead, endedActions, isDialogOpen, read]);

  const checkAgain = () => {
    dispatch(setOpeningSlide(undefined));
    return read();
  };

  const isLost = storageEnd === 'lost';
  const mergeMessage = isInMerge
    ? openMergeMessage
    : hasOlderMerge
      ? olderMergeMessage
      : '';
  const total = result
    ? result.files.length +
      result.courses.reduce(
        (sum, { rows, lessons }) =>
          sum + rows.length + lessons.reduce((n, l) => n + l.rows.length, 0),
        0,
      )
    : 0;
  const isBlocked = isReading || isLost || !isFsLoaded;
  // A review that is over does not stop the next pull.
  const isInReview =
    pullReview.status !== 'none' &&
    (pullReview.status !== 'outdated' || pullReview.isHalfway);
  const isPullOff =
    isBlocked || isInReview || !!mergeMessage || !isRepoConnectedToRemote;
  const status = isOpeningSlide
    ? 'Opening the slide'
    : isReading
      ? 'Comparing files'
      : !result
        ? ''
        : total
          ? count(total, 'change')
          : 'No new course changes';
  const rows = (list: ChangeRow[], open?: (slide: SlideText) => void) => (
    <List disablePadding>
      {list.map((row) => {
        const { after } = row;
        return (
          <Row
            key={row.id}
            row={row}
            commit={result?.commit ?? null}
            revision={revision}
            onOpenSlide={
              open && row.kind === 'slide' && after
                ? () => open(after)
                : undefined
            }
          />
        );
      })}
    </List>
  );

  return (
    <Box
      component="section"
      aria-label="Changes"
      sx={{ flex: 1, minWidth: 0, overflowY: 'auto', padding: 2 }}
    >
      <Stack spacing={2} sx={{ maxWidth: 1100, margin: '0 auto' }}>
        <Stack
          direction="row"
          useFlexGap
          spacing={1}
          sx={{ flexWrap: 'wrap', alignItems: 'center' }}
        >
          <Typography
            component="h1"
            variant="h5"
            sx={{ flex: 1, minWidth: 'max-content' }}
          >
            Changes
          </Typography>
          <Action isOff={isReading || isLost} onClick={checkAgain}>
            Check again
          </Action>
          <Action
            isOff={
              isBlocked ||
              isInReview ||
              !!mergeMessage ||
              !result?.reviewed.files.size
            }
            onClick={() => result && promptCommit(result.reviewed)}
          >
            Commit
          </Action>
          <Action isOff={isPullOff} onClick={promptPull}>
            Pull
          </Action>
          <Action
            isOff={isBlocked || !isRepoConnectedToRemote || !canPush}
            onClick={promptPush}
          >
            Push
          </Action>
        </Stack>

        <PullReview isOff={isLost || !isFsLoaded} />
        {facts && <Facts facts={facts} />}
        {!isElectron && fileSystem === fsType.localFileSystem && (
          <Typography variant="body2" color="text.secondary">
            Commits made elsewhere show here as changes.
          </Typography>
        )}
        {mergeMessage && (
          <Alert
            severity="warning"
            action={
              <Button
                size="small"
                color="inherit"
                onClick={() => dispatch(changeViewMode(ViewModeEnum.GitEditor))}
              >
                Open Source Control
              </Button>
            }
          >
            {mergeMessage}
          </Alert>
        )}
        {error && (
          <Alert
            severity="error"
            action={
              <Button size="small" color="inherit" onClick={checkAgain}>
                Try again
              </Button>
            }
          >
            Couldn't read the changes. {error}
          </Alert>
        )}
        <Typography role="status" variant="subtitle2">
          {status}
        </Typography>
        {isReading && !!compared && (
          // A screen reader would read out every number inside the status.
          <Typography variant="body2" color="text.secondary">
            {compared} files compared
          </Typography>
        )}
        {result && !total && (
          <Typography variant="body2" color="text.secondary">
            Edits to your slides and outline will appear here.
          </Typography>
        )}
        {result?.hasAppData && (
          <Typography variant="body2" color="text.secondary">
            The app also updated its own course data.
          </Typography>
        )}
        {result?.problems.map((problem) => (
          <Alert key={problem} severity="info">
            {problem}
          </Alert>
        ))}
        {result?.courses.map((course) => (
          <Box component="section" key={course.path}>
            <Typography component="h2" variant="h6">
              {course.title}
            </Typography>
            {!!course.rows.length && rows(course.rows)}
            {course.lessons.map((lesson) => (
              <Box key={lesson.path} sx={{ marginTop: 1.5 }}>
                <Typography component="h3" variant="subtitle1">
                  {lesson.title}
                </Typography>
                {rows(lesson.rows, ({ path, text }) =>
                  promptChangeCourse(course.path, {
                    lessonPath: lesson.path,
                    slidePath: path,
                    shownText: text,
                  }),
                )}
              </Box>
            ))}
          </Box>
        ))}
        {!!result?.files.length && (
          <Box component="section">
            <Typography component="h2" variant="h6">
              Other files
            </Typography>
            {rows(result.files)}
          </Box>
        )}
      </Stack>
    </Box>
  );
}
