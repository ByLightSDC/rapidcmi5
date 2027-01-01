import { Alert, Box, Button, Stack, Typography } from '@mui/material';
import { visuallyHidden } from '@mui/utils';
import { modal, reviewLayout, ToolButton } from '@rapid-cmi5/ui';
import { ChevronLeft, RefreshCw } from 'lucide-react';
import {
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import { ChangesPanelContext } from './ChangesPanelContext';
import { ChangeDetail, type Place } from './ChangeDetail';
import {
  ChangeList,
  changeGroups,
  suggestedText,
  type SelectedChange,
} from './ChangeList';
import { VersionForm, notKnown } from './VersionForm';
import { useDispatch, useSelector } from 'react-redux';
import { errorMessage } from '../../services/git/gitErrors';
import type { ProjectChanges } from '../../services/git/projectChanges';
import type { ProjectFacts } from '../../services/git/projectFacts';
import {
  openMergeMessage,
  olderMergeMessage,
} from '../../services/git/pullMessages';
import { fsType } from '../../services/storage/repository';
import { ViewModeEnum } from '../../state/dialogs/CourseBuilderTypes';
import { GitContext } from '../../state/session/GitContext';
import {
  changeViewMode,
  setOpeningSlide,
} from '../../state/store/courseBuilderReducer';
import type { RootState } from '../../state/store/store';
import { dateTimeText } from '../../shared/dateText';
import { PullReview } from './PullReview';

const count = (number: number, name: string) =>
  `${number} ${name}${number === 1 ? '' : 's'}`;

/** Shows what changed since the last commit, by course, lesson and slide. */
export function ChangesScreen({
  openDeveloperSettings,
}: {
  openDeveloperSettings?: () => void;
}) {
  const dispatch = useDispatch();
  const {
    gitRepoCommits,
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
  const [manualCheck, setManualCheck] = useState(0);
  const [revision, setRevision] = useState(0);
  const request = useRef(0);
  // The number of ended actions that the last finished read has seen.
  const finishedRead = useRef<number | null>(null);
  const frame = useContext(ChangesPanelContext);
  const lastShown = frame?.lastShown;
  const readers = {
    endedActions,
    lastShown,
    revision,
    handleReadStatus,
    readChanges,
    readProjectFacts,
  };
  const latest = useRef(readers);
  latest.current = readers;

  const read = useCallback(async (manual = false) => {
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
      const { lastShown: kept, revision: earlier } = latest.current;
      // The first list brings back the change from before the editor was open.
      if (!earlier) setPlace((place) => ({ ...place, revision: id }));
      else if (kept?.current) kept.current = { id: kept.current.id };
      if (manual) setManualCheck(id);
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
    setSelection(latest.current.lastShown?.current?.id);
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
    return read(true);
  };

  const isLost = storageEnd === 'lost';
  const mergeMessage = isInMerge
    ? openMergeMessage
    : hasOlderMerge
      ? olderMergeMessage
      : '';
  const [reviewList, setReviewList] = useState<HTMLDivElement | null>(null);
  const header = frame?.header;
  const [selection, setSelection] = useState<string>();
  const [place, setPlace] = useState<Place & { revision?: number }>(
    lastShown?.current ?? {},
  );
  const groups = useMemo(() => (result ? changeGroups(result) : []), [result]);
  const items: SelectedChange[] = groups.flatMap<SelectedChange>(
    (group) => group.items,
  );
  const selected = items.find(({ row }) => row.id === selection) ?? items[0];
  const total = items.length;
  /** Shows an item of the list, and one of its changes when the arrows led there. */
  const show = (id: string, next: Place = {}) => {
    setSelection(id);
    setPlace({ ...next, revision });
    if (lastShown) lastShown.current = { ...next, id };
  };
  const stepTo = (item: SelectedChange | undefined, next: Place) =>
    item && (() => show(item.row.id, next));
  const at = selected ? items.indexOf(selected) : -1;
  const isBlocked = isReading || isLost || !isFsLoaded;
  // A review that is over does not stop the next pull.
  const isInReview =
    pullReview.status !== 'none' &&
    (pullReview.status !== 'outdated' || pullReview.isHalfway);
  const checkButton = useRef<HTMLButtonElement>(null);
  const backButton = useRef<HTMLButtonElement>(null);
  const wasReviewing = useRef(false);
  const hasDetail = !isInReview && !!selected && !!result;
  // The review stands in for the header, so its button comes back a moment later. An
  // item that is read after that has a header with a button of its own.
  useEffect(() => {
    if (isInReview) {
      wasReviewing.current = true;
      return;
    }
    const next = backButton.current ?? checkButton.current;
    if (!wasReviewing.current || !next) return;
    const { activeElement } = document;
    if (activeElement === document.body) next.focus();
    else if (activeElement !== next) wasReviewing.current = false;
  }, [hasDetail, header, isInReview]);
  const isPullOff =
    isBlocked || isInReview || !!mergeMessage || !isRepoConnectedToRemote;
  const checked = result && !isReading;
  const first =
    checked && result.commit === null && facts?.committed.kind === 'known';
  const clean =
    checked &&
    isFsLoaded &&
    facts?.committed.kind === 'known' &&
    facts.unsaved.kind === 'known' &&
    !first &&
    !total &&
    !result.hasAppData &&
    !result.problems.length &&
    !result.reviewed.files.size &&
    !isInReview &&
    !mergeMessage &&
    !isLost;
  const status = isOpeningSlide
    ? 'Opening the slide'
    : isReading
      ? 'Comparing files'
      : !result
        ? ''
        : total
          ? count(total, 'change')
          : '';
  const reason = !isFsLoaded
    ? 'Waiting for project files.'
    : isLost
      ? 'This project is read-only here.'
      : isReading
        ? 'Checking changes…'
        : !result
          ? 'Check the changes before committing.'
          : isInReview || mergeMessage
            ? 'Finish the review first.'
            : !result.reviewed.files.size
              ? 'There are no changes to commit.'
              : '';
  const last = gitRepoCommits.find(
    (item) => item.oid === result?.commit,
  )?.commit;
  const actions = (
    <Stack direction="row" alignItems="center" gap={1}>
      {checked && !isInReview && (
        <Box component="span" aria-hidden="true" sx={reviewLayout.count}>
          {total}
        </Box>
      )}
      <ToolButton
        compact
        keepFocusable
        ref={checkButton}
        label="Check again"
        hint={
          !isElectron && fileSystem === fsType.localFileSystem
            ? 'Check again. Commits made elsewhere show here as changes.'
            : undefined
        }
        Icon={RefreshCw}
        disabled={isReading}
        onClick={checkAgain}
      />
    </Stack>
  );
  const notices = (
    <>
      {first && <Typography>No commits yet.</Typography>}
      {clean && (
        <Stack
          sx={{ flex: 1, justifyContent: 'center', px: 2, textAlign: 'center' }}
          spacing={1}
        >
          <Typography variant="subtitle1">
            No changes since your last commit.
          </Typography>
          {last && (
            <Typography variant="body2" color="text.secondary">
              {dateTimeText(last.committer.timestamp * 1000)} · {last.message}
            </Typography>
          )}
        </Stack>
      )}

      {facts?.unsaved.kind === 'unknown' && (
        <Alert severity="warning">{notKnown(facts.unsaved)}</Alert>
      )}
      {facts?.remote.kind === 'unknown' && (
        <Alert severity="warning">{notKnown(facts.remote)}</Alert>
      )}
      {facts?.committed.kind === 'unknown' && (
        <Alert severity="warning">{notKnown(facts.committed)}</Alert>
      )}
      {mergeMessage && (
        <Alert
          severity="warning"
          action={
            <Button
              size="small"
              color="inherit"
              onClick={() =>
                openDeveloperSettings
                  ? openDeveloperSettings()
                  : dispatch(changeViewMode(ViewModeEnum.GitEditor))
              }
            >
              {openDeveloperSettings
                ? 'Developer tools settings'
                : 'Open Source Control'}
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
      {isReading && !!compared && (
        <Typography variant="body2" color="text.secondary">
          {compared} files compared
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
    </>
  );
  const back = frame?.narrow && (
    <Button
      startIcon={<ChevronLeft />}
      sx={reviewLayout.back}
      ref={backButton}
      aria-label="Back to Changes"
      onClick={frame.showList}
    >
      Changes
    </Button>
  );
  const detail = (
    <Stack sx={reviewLayout.detail}>
      {back && !hasDetail && <Box sx={reviewLayout.header}>{back}</Box>}
      <Stack
        spacing={1}
        sx={{
          ...reviewLayout.notes,
          ...(!hasDetail && !isInReview && reviewLayout.onlyNotes),
        }}
      >
        {(!frame?.narrow || !selected) && notices}
      </Stack>
      <Box
        data-scroller
        sx={{
          ...reviewLayout.review,
          ...(isInReview && reviewLayout.onlyNotes),
        }}
      >
        <PullReview panel={reviewList} isOff={isLost || !isFsLoaded} />
      </Box>
      {hasDetail && (
        <ChangeDetail
          item={selected}
          commit={result.commit}
          revision={revision}
          back={back}
          // A number from before another comparison can mean another change.
          place={
            place.revision === revision && selected.row.id === selection
              ? place
              : {}
          }
          onStep={(number) => show(selected.row.id, { number })}
          onPreviousItem={stepTo(items[at - 1], { number: 0, isFromEnd: true })}
          onNextItem={stepTo(items[at + 1], { number: 0 })}
        />
      )}
    </Stack>
  );
  return (
    <>
      {header && createPortal(actions, header)}
      <Box ref={setReviewList} sx={reviewLayout.reviewList} />
      <Stack sx={{ height: '100%', overflowY: 'auto' }}>
        <Typography
          role="status"
          variant="body2"
          sx={
            total && !isReading && !isOpeningSlide
              ? visuallyHidden
              : reviewLayout.notices
          }
        >
          {status}
        </Typography>
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
          }}
        >
          {facts?.unsaved.kind === 'known' && facts.unsaved.value && (
            <Alert severity="warning">
              The editor has unsaved changes.{' '}
              {isInReview
                ? 'Saving waits until the pull is finished.'
                : 'Save them to include them in this commit.'}
            </Alert>
          )}
          {frame?.narrow && (
            <Stack
              spacing={1}
              sx={[reviewLayout.notices, !!clean && { flex: 1 }]}
            >
              {notices}
            </Stack>
          )}
          {frame?.narrow && pullReview.status !== 'none' && (
            <Button onClick={frame.showEditor}>Open review</Button>
          )}
          <ChangeList
            groups={groups}
            multiple={(result?.courses.length ?? 0) > 1}
            selected={selected?.row.id}
            select={(id) => {
              show(id);
              frame?.showEditor();
            }}
          />
        </Box>
        {facts?.saved.kind === 'known' && (
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ px: 2, pb: 1 }}
          >
            Last course save · {facts.saved.value.project},{' '}
            {dateTimeText(facts.saved.at)}
          </Typography>
        )}
        <VersionForm
          manualCheck={manualCheck}
          items={items}
          key={frame?.commitDraft.projectId ?? currentRepo}
          reviewed={result?.reviewed}
          suggestion={
            suggestedText(items) ||
            (result?.hasAppData ? 'Updated course data' : '')
          }
          reason={reason}
          facts={facts}
          pullOff={isPullOff}
          pushOff={isBlocked || !isRepoConnectedToRemote || !canPush}
        />
      </Stack>
      {frame?.editor && createPortal(detail, frame.editor)}
    </>
  );
}
