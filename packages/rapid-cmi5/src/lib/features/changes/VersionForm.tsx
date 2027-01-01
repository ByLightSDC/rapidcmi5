import { emailProblem } from '@rapid-cmi5/cmi5-build-common';
import { visuallyHidden } from '@mui/utils';
import { Alert, Button, Link, Stack, Tooltip, Typography } from '@mui/material';
import {
  DESCRIPTION_GROUP,
  NAME_GROUP_OPT,
  TextFieldMainUi,
  controlSizes,
  reviewLayout,
} from '@rapid-cmi5/ui';
import { ArrowUp, ArrowDown, GitCommitHorizontal } from 'lucide-react';
import { useContext, useId, useEffect, useRef, useState } from 'react';
import { useSelector } from 'react-redux';
import { changedAfterReview, type SelectedChange } from './ChangeList';
import {
  CommitRefusedError,
  CommitNotConfirmedError,
} from '../../services/course/authorError';
import type { Reviewed } from '../../services/git/commitRules';
import { errorMessage } from '../../services/git/gitErrors';
import type { Fact, ProjectFacts } from '../../services/git/projectFacts';
import { useRC5Prompts } from '../../state/dialogs/useRC5Prompts';
import { ChangesPanelContext, type CommitDraft } from './ChangesPanelContext';
import { storedAuthor } from './storedAuthor';
import { GitContext } from '../../state/session/GitContext';
import { dateTimeText } from '../../shared/dateText';
import { fsType } from '../../services/storage/repository';
import type { RootState } from '../../state/store/store';

/** The message grows to about 150 px and then scrolls. */
const messageRows = 7;

export const notKnown = ({
  code,
  reason,
}: Extract<Fact<never>, { kind: 'unknown' }>) =>
  code === 'notChecked'
    ? 'Not checked yet'
    : code === 'noPushConfirmed'
      ? 'No push confirmed yet'
      : "Couldn't check. " + reason;

function sharingStatus({ unpushed, pushed }: ProjectFacts) {
  if (unpushed.kind === 'unknown')
    return (
      <>
        {notKnown(unpushed)}
        {pushed.kind === 'unknown' &&
          !pushed.code &&
          pushed.reason !== unpushed.reason && <span> {notKnown(pushed)}</span>}
      </>
    );
  const number = unpushed.value;
  if (number)
    return number === 1
      ? '1 commit not pushed'
      : number + ' commits not pushed';
  if (pushed.kind === 'unknown') return notKnown(pushed);
  return (
    (pushed.value ? 'Has every commit, as of ' : 'Last checked ') +
    dateTimeText(pushed.at)
  );
}

/**
 * Whether a listed change that a message was typed for still waits for a commit. A
 * pull or the commit of another file can move the branch and leave it as it was.
 */
function isWaiting(
  { reviewed: described, paths }: CommitDraft,
  items: SelectedChange[],
  now?: Reviewed,
) {
  if (!described || !now) return true;
  // A message typed before anything changed has no files of its own yet.
  if (described.commit === now.commit)
    return !paths?.size || [...paths].some((path) => now.files.has(path));
  return items.some(({ row }) =>
    [row.path, row.before?.path, row.after?.path].some(
      (path) =>
        path !== undefined &&
        (!paths || paths.has(path)) &&
        described.files.has(path) &&
        described.files.get(path) === now.files.get(path),
    ),
  );
}

const pathsOf = (reviewed?: Reviewed) =>
  reviewed && new Set(reviewed.files.keys());

export function VersionForm({
  reviewed,
  manualCheck,
  items,
  suggestion,
  reason,
  facts,
  pullOff,
  pushOff,
}: {
  reviewed?: Reviewed;
  manualCheck: number;
  items: SelectedChange[];
  suggestion: string;
  reason: string;
  facts: ProjectFacts | null;
  pullOff: boolean;
  pushOff: boolean;
}) {
  const {
    pushBranch,
    currentGitConfig,
    handleCommit,
    isRepoConnectedToRemote,
    isElectron,
  } = useContext(GitContext);
  const { promptPull, promptPush, promptGitConfig } = useRC5Prompts();
  const frame = useContext(ChangesPanelContext);
  const savedDraft = frame?.commitDraft;
  const [draft, setDraft] = useState(savedDraft?.current);
  const [committed, setCommitted] = useState<{
    before: Reviewed;
    after: Reviewed;
  }>();
  // Until the next comparison, new text describes what comes after the last commit.
  const latest = committed?.before === reviewed ? committed?.after : reviewed;
  const changeDraft = (text: string) => {
    const next = { text, reviewed: latest, paths: pathsOf(latest) };
    setDraft(next);
    // A cleared message makes room for the suggestion when the author comes back.
    if (savedDraft) savedDraft.current = text ? next : undefined;
  };
  const waiting = !!draft && isWaiting(draft, items, latest);
  useEffect(() => {
    // A message that still waits describes what the newest comparison lists.
    if (!latest || !draft || !waiting || draft.reviewed === latest) return;
    // A change that came after the text was typed does not keep the message, also
    // when it is in a file whose described change was committed before.
    const left = [...(draft.paths ?? [])].filter((path) =>
      latest.files.has(path),
    );
    const paths = left.length ? new Set(left) : pathsOf(latest);
    const next = { ...draft, reviewed: latest, paths };
    setDraft(next);
    if (savedDraft?.current === draft) savedDraft.current = next;
  }, [draft, latest, savedDraft, waiting]);
  const stored = storedAuthor(currentGitConfig);
  const [typedName, setName] = useState<string>();
  const [typedEmail, setEmail] = useState<string>();
  const name = typedName ?? currentGitConfig.authorName ?? '';
  const email = typedEmail ?? currentGitConfig.authorEmail ?? '';
  const [addressProblem, setAddressProblem] = useState<string>();
  const [invalid, setInvalid] = useState('');
  const [problem, setProblem] = useState('');
  const [saved, setSaved] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [unconfirmed, setUnconfirmed] = useState(false);
  useEffect(() => {
    if (suggestion && reviewed?.commit === saved) setSaved(undefined);
  }, [suggestion, reviewed?.commit, saved]);
  // A background read after a failure must leave the warning in place.
  useEffect(() => {
    setProblem('');
    setUnconfirmed(false);
  }, [manualCheck]);
  const submitting = useRef(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const isInBrowser = useSelector(
    ({ repoManager }: RootState) =>
      repoManager.repoAccessObject?.fileSystemType === fsType.inBrowser,
  );
  const commitPlace = isElectron
    ? 'on this device.'
    : isInBrowser
      ? 'in this browser.'
      : 'in the project folder.';
  const hint = useId();
  const message = waiting ? draft.text : suggestion;
  const off = busy || unconfirmed || !!reason;
  const number =
    facts?.unpushed.kind === 'known' ? facts.unpushed.value : undefined;
  const save = async () => {
    if (!reviewed || off || submitting.current) return;
    const { name: authorName, email: authorEmail } = stored ?? {
      name: name.trim(),
      email: email.trim(),
    };
    if (!message.trim() || !DESCRIPTION_GROUP.isValidSync(message)) {
      setInvalid(
        message.trim()
          ? 'Check the description and remove any extra spaces.'
          : 'Describe what you changed.',
      );
      field.current?.focus();
      return;
    }
    if (
      !authorName ||
      !NAME_GROUP_OPT.isValidSync(authorName) ||
      !authorEmail ||
      emailProblem(authorEmail)
    ) {
      setAddressProblem(
        authorEmail ? emailProblem(authorEmail) : 'Enter your email.',
      );
      setProblem('Check your name and email address.');
      return;
    }
    submitting.current = true;
    setBusy(true);
    setSaved(undefined);
    setProblem('');
    setAddressProblem(undefined);
    try {
      const outcome = await handleCommit(
        {
          authorName,
          authorEmail: authorEmail.toLowerCase(),
          commitMessage: message,
          branch: reviewed.branch || '',
        },
        reviewed,
      );
      if (outcome?.status === 'nothingToCommit')
        setProblem('There were no changes to commit.');
      else if (outcome?.status === 'committed') {
        setCommitted({
          before: reviewed,
          after: { ...reviewed, commit: outcome.commit, files: new Map() },
        });
        setDraft(undefined);
        if (savedDraft && savedDraft.current === draft)
          savedDraft.current = undefined;
        setSaved(outcome.commit);
      }
    } catch (error) {
      const uncertain = error instanceof CommitNotConfirmedError;
      setUnconfirmed(uncertain);
      setProblem(
        error instanceof CommitRefusedError && error.changedFiles?.length
          ? changedAfterReview(error.changedFiles, items)
          : (uncertain ? '' : 'Commit failed. ') + errorMessage(error),
      );
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };
  return (
    <Stack
      component="form"
      noValidate
      aria-label="Commit changes"
      data-covers={frame?.covers}
      sx={reviewLayout.footer}
      spacing={1}
      onSubmit={(event) => {
        event.preventDefault();
        return save();
      }}
    >
      {problem && <Alert severity="error">{problem}</Alert>}
      {saved && saved === reviewed?.commit && !suggestion && (
        <Typography role="status" variant="body2">
          Changes committed.
        </Typography>
      )}
      <TextFieldMainUi
        id={hint + '-message'}
        stacked
        isFullWidth
        isClearable={false}
        label="Commit message"
        multiline
        minRows={2}
        maxRows={messageRows}
        inputRef={field}
        defaultValue={message}
        disabled={busy}
        error={!!invalid}
        helperText={invalid}
        onChange={(value: string) => {
          changeDraft(value);
          setInvalid('');
          setSaved(undefined);
        }}
      />
      {!stored && (
        <TextFieldMainUi
          stacked
          id={hint + '-name'}
          isFullWidth
          isClearable={false}
          label="Author name"
          required
          defaultValue={name}
          onChange={setName}
        />
      )}
      {!stored && (
        <TextFieldMainUi
          stacked
          id={hint + '-email'}
          isFullWidth
          isClearable={false}
          type="email"
          label="Email"
          required
          defaultValue={email}
          error={!!addressProblem}
          helperText={addressProblem}
          onChange={(value: string) => {
            setEmail(value);
            setAddressProblem(undefined);
          }}
        />
      )}
      <Tooltip
        describeChild
        disableInteractive
        placement="top"
        title={
          reason ||
          'Keeps this state of the course in the Git history ' + commitPlace
        }
      >
        <span>
          <Button
            fullWidth
            startIcon={<GitCommitHorizontal size={controlSizes.icon} />}
            type={off ? 'button' : 'submit'}
            variant="contained"
            aria-describedby={hint}
            aria-disabled={off}
            className={off ? 'Mui-disabled' : undefined}
          >
            {busy ? 'Committing…' : 'Commit'}
          </Button>
        </span>
      </Tooltip>
      <Typography
        id={hint}
        variant="caption"
        color="text.secondary"
        sx={
          reason && reason !== 'There are no changes to commit.'
            ? undefined
            : visuallyHidden
        }
      >
        {reason ||
          'This commit includes every file listed in Changes, even files left unstaged in Source Control.'}{' '}
        {!reason && reviewed?.branch}
      </Typography>
      {isRepoConnectedToRemote ? (
        <>
          <Stack
            direction="row"
            gap={1}
            flexWrap="wrap"
            sx={{ '& > span': { flex: 1 } }}
          >
            <Tooltip
              describeChild
              title="Gets commits from the remote repository."
            >
              <span>
                <Button
                  fullWidth
                  startIcon={<ArrowDown size={controlSizes.icon} />}
                  variant="outlined"
                  aria-disabled={pullOff || busy}
                  disabled={pullOff || busy}
                  onClick={promptPull}
                >
                  Pull
                </Button>
              </span>
            </Tooltip>
            <Tooltip
              describeChild
              title="Sends your commits to the remote repository."
            >
              <span>
                <Button
                  fullWidth
                  startIcon={<ArrowUp size={controlSizes.icon} />}
                  variant="outlined"
                  aria-disabled={pushOff || busy}
                  disabled={pushOff || busy}
                  onClick={promptPush}
                >
                  Push{number ? ' ' + number : ''}
                </Button>
              </span>
            </Tooltip>
          </Stack>
          {facts && (
            <Typography variant="caption" color="text.secondary">
              {sharingStatus(facts)}
              {pushBranch && number !== undefined && ' · ' + pushBranch}
            </Typography>
          )}
        </>
      ) : (
        facts?.remote.kind === 'known' &&
        !facts.remote.value && (
          <Tooltip
            describeChild
            title="Connect a Git repository, for example on GitHub, to push your commits and pull changes from others."
          >
            <Link
              component="button"
              type="button"
              variant="caption"
              onClick={promptGitConfig}
            >
              Add Git remote
            </Link>
          </Tooltip>
        )
      )}
    </Stack>
  );
}
