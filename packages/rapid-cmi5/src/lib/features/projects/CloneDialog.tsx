import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import LinearProgress from '@mui/material/LinearProgress';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import {
  ButtonModalCancelUi,
  ButtonModalMainUi,
  ModalDialog,
  TextFieldMainUi,
  productTokens,
} from '@rapid-cmi5/ui';
import {
  canRememberAuthor,
  canRememberSignIn,
  CloneChecks,
  CloneField,
  cloneFields,
  cloneProblems,
  CloneProblems,
  cloneRequest,
  CloneRequest,
  CloneSignIn,
  CloneValues,
  hostText,
  isAdvancedField,
  repositoryOf,
  requestSignIn,
  SavedSignIn,
  shownSignIn,
  withoutStaleConsent,
  withSignIn,
  withUrl,
} from './cloneForm';
import {
  Choice,
  dialogSx,
  focusableIn,
  NewProjectHost,
  offeredPlace,
} from './NewProjectDialog';
import { ProjectHelpDialog } from './ProjectHelpDialog';
import { projectFolderName, projectNameFromUrl } from './projectName';
import { ReducedMotionTheme } from './ReducedMotionTheme';
import {
  browserUnreachableText,
  desktopUnreachableText,
  hasCredentials,
  serverOf,
} from './remoteUrl';

export interface CloneProgress {
  step: 'connecting' | 'receiving' | 'opening';
  done?: number;
  /** Left out when the server gives no total. */
  total?: number;
}

/** A clone that exists only in part, and what is still missing. */
export interface ClonedProject {
  name: string;
  /** The folder or browser storage that holds it, as the author knows it. */
  place: string;
  missing: 'files' | 'settings' | 'shortcut' | 'opening';
  /** What arrived before the clone ended, when files are missing. */
  received?: { done: number; total?: number };
}

/** The folder the author picked, which the next try can use without asking again. */
interface Picked {
  pickedFolder?: string;
}

export type CloneOutcome =
  | { kind: 'done' }
  | { kind: 'cancelled' | 'superseded'; created?: ClonedProject }
  /** The server answered 401 or 203. */
  | ({ kind: 'sign-in' } & Picked)
  | ({
      kind: 'failed';
      created?: ClonedProject;
      /** Where files may remain when the clean up failed or is uncertain. */
      leftAt?: string;
    } & Picked &
      (
        | { reason: 'unreachable' | 'not-found' }
        | { reason: 'other'; message: string; field?: CloneField }
      ));

export interface CloneDialogProps {
  open: boolean;
  host: NewProjectHost;
  /** Names of shortcuts, browser projects and existing project folders. */
  takenNames: readonly string[];
  /** Each one is shown and sent only when the URL names its own server. */
  savedSignIns?: readonly SavedSignIn[];
  /** Fills the author that was not typed, also when it changes later. */
  gitAccount?: { name: string; email: string };
  /**
   * Refuses an empty commit author. A host sets it while its first commit does
   * not ask for a missing author yet.
   */
  requireCommitAuthor?: boolean;
  /** Starts at once, inside the click or key press that a folder picker needs. */
  onClone: (
    request: CloneRequest,
    onProgress: (progress: CloneProgress) => void,
  ) => Promise<CloneOutcome>;
  /**
   * Does only what is still missing, in the same place. A host that never
   * reports a part of a project needs none.
   */
  onRetry?: (
    created: ClonedProject,
    signIn: CloneSignIn | undefined,
    onProgress: (progress: CloneProgress) => void,
  ) => Promise<CloneOutcome>;
  /**
   * Asks the running clone to stop. Its outcome says what was received.
   * Without it a running clone cannot be cancelled, so the host must always
   * settle the promise that it returned.
   */
  onStop?: () => void;
  /** Without it the dialog offers no way to the Git account settings. */
  onOpenGitAccount?: () => void;
  /**
   * Set when the app can save a sign-in. Without it the dialog offers no saving,
   * and the host decides how long a typed sign-in stays in memory.
   */
  offerRememberSignIn?: boolean;
  /** Called after a cancel and after the project opened. */
  onClose: () => void;
}

type FocusTarget = CloneField | 'main' | 'status' | 'message';

interface Failure {
  message: string;
  field?: CloneField;
  /** True when nothing failed, and the author only has to enter something. */
  needsInput?: boolean;
}

/** Input that is missing or can be corrected is amber. Red is for what failed. */
const needsInputSx = {
  '& .MuiFormLabel-root.Mui-error, & .MuiFormLabel-asterisk.Mui-error': {
    color: 'warning.main',
  },
  // The class of the root makes this rule stronger than the red one of MUI.
  '& .MuiOutlinedInput-root.Mui-error .MuiOutlinedInput-notchedOutline': {
    borderColor: 'warning.main',
  },
};

/**
 * The focus ring of the brand kit. A dialog is outside the element that holds
 * the CSS variables of the theme, so the colour comes from the palette.
 */
const focusRingSx = {
  '&:focus-visible': {
    outline: `${productTokens.focusWidth}px solid`,
    outlineColor: 'primary.main',
    outlineOffset: `${productTokens.focusWidth}px`,
  },
};

/** The steps that follow a complete clone, as they read after "Retry". */
const lastSteps = {
  settings: 'writing the Git settings',
  shortcut: 'adding it to Recent projects',
  opening: 'opening it',
};

function countText({ done, total }: { done: number; total?: number }): string {
  return total ? `${done} of ${total}` : `${done}`;
}

function partText(
  place: string,
  { missing, received }: ClonedProject,
  stopped: boolean,
  reason: string | undefined,
): string {
  if (missing === 'files') {
    const count = received ? ` (${countText(received)} received)` : '';
    return stopped
      ? `Stopped. ${place} holds only part of the repository${count}.`
      : `Only part of the repository is at ${place}${count}. ${reason ?? ''}`.trim();
  }
  const step = lastSteps[missing];
  return stopped
    ? `Stopped. The repository was cloned to ${place}, but ${step} is still missing.`
    : `Cloned to ${place}, but ${step} failed${reason ? `: ${reason}` : '.'}`;
}

/**
 * Asks for a repository to clone. Only the URL and the name are asked, and on
 * the web the place. Each opening starts with a fresh form, and closing drops
 * every late answer.
 */
export function CloneDialog({ open, ...props }: CloneDialogProps) {
  return open ? <OpenCloneDialog {...props} /> : null;
}

const noSignIns: readonly SavedSignIn[] = [];

function OpenCloneDialog({
  host,
  takenNames,
  savedSignIns = noSignIns,
  gitAccount,
  requireCommitAuthor = false,
  onClone,
  onRetry,
  onStop,
  onOpenGitAccount,
  offerRememberSignIn = false,
  onClose,
}: Omit<CloneDialogProps, 'open'>) {
  const idPrefix = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const reducedMotion = useMediaQuery('(prefers-reduced-motion: reduce)');
  const browserSentence =
    host.kind === 'web' ? host.browserSentence : undefined;
  const canPickFolder = host.kind === 'web' && host.canPickFolder;
  // A browser without a folder picker and without browser storage has nowhere
  // to keep a project.
  const hasNoPlace =
    host.kind === 'web' && !canPickFolder && browserSentence === undefined;

  const [values, setValues] = useState<CloneValues>({
    url: '',
    name: '',
    place: offeredPlace(host, 'folder'),
    branch: '',
    rememberSignIn: false,
    authorName: gitAccount?.name ?? '',
    authorEmail: gitAccount?.email ?? '',
    rememberAuthor: false,
    shallow: false,
  });
  // A sign-in can change or end while the form is open. Its author must not stay
  // in the form then, but what a person typed does.
  const [typedAuthor, setTypedAuthor] = useState({ name: false, email: false });
  const [shownAccount, setShownAccount] = useState(gitAccount);
  if (
    gitAccount?.name !== shownAccount?.name ||
    gitAccount?.email !== shownAccount?.email
  ) {
    setShownAccount(gitAccount);
    setValues((current) => ({
      ...current,
      authorName: typedAuthor.name
        ? current.authorName
        : (gitAccount?.name ?? ''),
      authorEmail: typedAuthor.email
        ? current.authorEmail
        : (gitAccount?.email ?? ''),
      rememberAuthor:
        current.rememberAuthor && typedAuthor.name && typedAuthor.email,
    }));
  }
  const [submitted, setSubmitted] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  // A new count draws the URL field anew, also when its value stays empty.
  const [urlCount, setUrlCount] = useState(0);
  const [signInCleared, setSignInCleared] = useState(false);
  const [signInAskedFor, setSignInAskedFor] = useState<string>();
  const [pickedFolder, setPickedFolder] = useState<string>();
  const [work, setWork] = useState<{
    progress?: CloneProgress;
    stopping: boolean;
  }>();
  // No text of the host may show a token that this dialog sent.
  const [sentTokens, setSentTokens] = useState<readonly string[]>([]);
  const [failure, setFailure] = useState<Failure>();
  // This stays in view while the author corrects a field, until the next try.
  const [leftAt, setLeftAt] = useState<string>();
  const [partial, setPartial] = useState<{
    created: ClonedProject;
    stopped: boolean;
  }>();

  // The refs answer at once, before a second click can see the new state.
  const runningRef = useRef(false);
  const runRef = useRef(0);
  useEffect(
    () => () => {
      runRef.current += 1;
    },
    [],
  );

  const [focusRequest, setFocusRequest] = useState<{ target: FocusTarget }>();
  useEffect(() => {
    if (!focusRequest) return;
    const place = formRef.current?.querySelector<HTMLElement>(
      `[data-focus="${focusRequest.target}"]`,
    );
    if (place) focusableIn(place)?.focus();
  }, [focusRequest]);
  const moveFocus = (target: FocusTarget) => setFocusRequest({ target });

  const locked = Boolean(work || partial);
  const server = serverOf(values.url);
  // The rest of the files comes from the server, which may ask for a sign-in.
  const signInLocked = Boolean(
    work || !server || (partial && partial.created.missing !== 'files'),
  );
  const folderName = projectFolderName(values.name);
  const checks: CloneChecks = {
    takenNames,
    savedSignIns,
    requireCommitAuthor,
    signInAskedFor,
  };
  // The host can take a switch away while the dialog is open. The form then
  // drops what it held for it, so that no request goes by a choice that the
  // author can no longer see.
  const place = offeredPlace(host, values.place);
  if (place !== values.place) {
    // A folder picked before belongs to the choice that the form leaves.
    setPickedFolder(undefined);
    setValues((current) => ({ ...current, place }));
  }
  // Without any place, the folder picked before cannot be used any more.
  if (hasNoPlace && pickedFolder !== undefined) setPickedFolder(undefined);
  if (!offerRememberSignIn && values.rememberSignIn) {
    setValues((current) => ({ ...current, rememberSignIn: false }));
  }
  const signIn = shownSignIn(values, savedSignIns);
  const isFilledIn = !values.typedSignIn && signIn.user !== '';
  const serverName = server?.replace(/^https?:\/\//, '') ?? '';

  const signInHint = !server
    ? 'Enter the repository URL first.'
    : isFilledIn
      ? signIn.inMemoryOnly
        ? `Entered earlier for ${serverName}. It is not saved.`
        : `Saved for ${serverName}.`
      : signInCleared
        ? 'Cleared because the server changed. Enter the sign-in for this server.'
        : undefined;

  // Once a part of the project exists, only a sign-in for the rest can change.
  const problemsOf = (current: CloneValues): CloneProblems => {
    const found = cloneProblems(current, checks);
    if (!partial) return found;
    return signInLocked
      ? {}
      : {
          signInUser: found.signInUser,
          signInPassword: found.signInPassword,
        };
  };

  // The dialog shows a failure of a field it does not have, or that can no
  // longer be changed, as a message.
  const canShowOn = (field: CloneField, created: ClonedProject | undefined) => {
    if (created) {
      return created.missing === 'files' && field.startsWith('signIn');
    }
    return field !== 'place' || browserSentence !== undefined;
  };

  const problems: CloneProblems = submitted ? problemsOf(values) : {};
  if (failure?.field) problems[failure.field] = failure.message;

  const change = (next: CloneValues) => {
    setValues(withoutStaleConsent(next));
    setFailure(undefined);
  };

  const changeUrl = (url: string) => {
    if (hasCredentials(url)) {
      // The field shows what it holds, so a password does not stay in it.
      change({ ...values, url: '' });
      setFailure({
        field: 'url',
        needsInput: true,
        message:
          'The URL held a user name or a password, so it was removed. Enter it without them. Sign-in has its own fields under Advanced.',
      });
      setUrlCount(urlCount + 1);
      moveFocus('url');
      return;
    }
    const next = withUrl(values, url);
    if (values.typedSignIn && !next.typedSignIn) {
      setSignInCleared(true);
    }
    change(next);
  };

  const changeSignIn = (changed: { user?: string; password?: string }) => {
    setSignInCleared(false);
    change(withSignIn(values, savedSignIns, changed));
  };

  // Only a URL that can be used gives a name. Any other text may hold a password.
  const withSuggestedName = () => {
    const url = repositoryOf(values.url);
    return values.name.trim() || !url
      ? values
      : { ...values, name: projectNameFromUrl(url) };
  };
  const suggestName = () => {
    const next = withSuggestedName();
    if (next.name !== values.name) change(next);
  };

  const showFailure = (shown: Failure, created: ClonedProject | undefined) => {
    const field =
      shown.field && canShowOn(shown.field, created) ? shown.field : undefined;
    setFailure({ ...shown, field });
    if (field && isAdvancedField(field)) setAdvancedOpen(true);
    moveFocus(field ?? 'message');
  };

  const showOutcome = (
    outcome: CloneOutcome,
    sentSignIn: CloneSignIn | undefined,
    tokens: readonly string[],
  ) => {
    switch (outcome.kind) {
      case 'done':
        onClose();
        return;
      case 'cancelled':
      case 'superseded':
        if (outcome.created) {
          setPartial({ created: outcome.created, stopped: true });
        }
        if (outcome.kind === 'cancelled') {
          moveFocus(outcome.created || partial ? 'message' : 'main');
        }
        return;
      case 'sign-in':
        setPickedFolder(outcome.pickedFolder);
        setSignInAskedFor(repositoryOf(values.url));
        showFailure(
          sentSignIn
            ? {
                field: 'signInPassword',
                message:
                  'This server refused the sign-in. Check the user name and the token.',
              }
            : {
                field: 'signInUser',
                needsInput: true,
                message: 'This server asks you to sign in.',
              },
          partial?.created,
        );
        return;
      case 'failed': {
        setPickedFolder(outcome.pickedFolder);
        setLeftAt(outcome.leftAt);
        // A retry that failed without a report leaves the known part in place.
        const created = outcome.created ?? partial?.created;
        setPartial(created && { created, stopped: false });
        showFailure(
          outcome.reason === 'other'
            ? {
                field: outcome.field,
                message: hostText(outcome.message, tokens),
              }
            : outcome.reason === 'not-found'
              ? {
                  field: 'url',
                  message:
                    'No repository was found at this URL. Check it, and sign in under Advanced if the repository is private.',
                }
              : {
                  message:
                    host.kind === 'web'
                      ? browserUnreachableText('clone', serverName)
                      : desktopUnreachableText(serverName),
                },
          created,
        );
      }
    }
  };

  const run = (
    sentSignIn: CloneSignIn | undefined,
    start: (
      onProgress: (progress: CloneProgress) => void,
    ) => Promise<CloneOutcome>,
  ) => {
    runningRef.current = true;
    runRef.current += 1;
    const current = runRef.current;
    const isCurrent = () => current === runRef.current;
    const tokens = sentSignIn
      ? [...sentTokens, sentSignIn.password]
      : sentTokens;
    setSentTokens(tokens);
    const finish = (outcome: CloneOutcome) => {
      if (!isCurrent()) return;
      runningRef.current = false;
      setWork(undefined);
      showOutcome(outcome, sentSignIn, tokens);
    };
    setFailure(undefined);
    setLeftAt(undefined);
    setWork({ stopping: false });
    moveFocus('status');
    // The call starts inside this event, because a folder picker needs that.
    new Promise<CloneOutcome>((resolve) => {
      resolve(
        start((progress) => {
          if (isCurrent()) setWork((known) => known && { ...known, progress });
        }),
      );
    }).then(finish, () =>
      finish({
        kind: 'failed',
        reason: 'other',
        message:
          'Something went wrong, and it is not known what was received. Check the place of the project before you try again.',
      }),
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (runningRef.current || hasNoPlace) return;
    setSubmitted(true);
    // Enter in the URL clones before the field is left, so it suggests here too.
    const complete = partial ? values : withSuggestedName();
    if (!partial) suggestName();
    const found = problemsOf(complete);
    const wrong = cloneFields.filter((field) => found[field]);
    if (wrong.length > 0) {
      if (wrong.some(isAdvancedField)) setAdvancedOpen(true);
      moveFocus(wrong[0]);
      return;
    }
    if (partial) {
      if (!onRetry) return;
      const { created } = partial;
      const sent = requestSignIn(values, savedSignIns);
      run(sent, (onProgress) => onRetry(created, sent, onProgress));
      return;
    }
    const request = cloneRequest(
      complete,
      savedSignIns,
      values.place === 'folder' && pickedFolder !== undefined,
    );
    if (request) {
      run(request.signIn, (onProgress) => onClone(request, onProgress));
    }
  };

  const stop = () => {
    setWork((known) => known && { ...known, stopping: true });
    moveFocus('status');
    onStop?.();
  };

  const textField = (
    field: Exclude<CloneField, 'place'>,
    label: string,
    value: string,
    onChange: (value: string) => void,
    more: {
      hint?: string;
      detail?: string;
      required?: boolean;
      disabled?: boolean;
      autoFocus?: boolean;
      placeholder?: string;
      type?: string;
      onBlur?: () => void;
    } = {},
  ) => {
    const { hint, detail, ...fieldProps } = more;
    const message = problems[field] ?? hint;
    const hasFailed = failure?.field === field && !failure.needsInput;
    return (
      <Box key={field === 'url' ? urlCount : field} data-focus={field}>
        <TextFieldMainUi
          disabled={locked}
          {...fieldProps}
          id={`${idPrefix}${field}`}
          label={label}
          defaultValue={value}
          error={Boolean(problems[field])}
          sxProps={hasFailed ? undefined : needsInputSx}
          FormHelperTextProps={{
            sx: hasFailed
              ? undefined
              : { '&.Mui-error': { color: 'warning.main' } },
          }}
          helperText={
            message && detail ? (
              <>
                {message}
                <br />
                {detail}
              </>
            ) : (
              message || detail
            )
          }
          isClearable={false}
          isFullWidth
          onChange={onChange}
        />
      </Box>
    );
  };

  const placeProblemId = `${idPrefix}place-problem`;
  const advancedId = `${idPrefix}advanced`;
  const messageId = `${idPrefix}message`;
  const alertFailure = failure?.field ? undefined : failure;
  const hasAlert = Boolean(!work && (partial || alertFailure || leftAt));
  // Only the sentence about a part names the reason of its failure.
  const partMessage =
    partial &&
    partText(
      hostText(partial.created.place, sentTokens),
      partial.created,
      partial.stopped,
      alertFailure?.message,
    );
  const isLastStep = Boolean(partial && partial.created.missing !== 'files');

  const progress = work?.stopping ? undefined : work?.progress;
  const stepTexts: Record<CloneProgress['step'], string> = {
    connecting: `Connecting to ${serverName}.`,
    receiving: 'Receiving files.',
    opening: 'Opening the project.',
  };
  const workingText = isLastStep ? 'Retrying…' : 'Cloning…';
  const statusText = !work
    ? ''
    : work.stopping
      ? 'Stopping. The clone that is running has to end first.'
      : `${workingText} ${progress ? stepTexts[progress.step] : ''}`.trim();
  const counted =
    progress?.step === 'receiving' && progress.done !== undefined
      ? { done: progress.done, total: progress.total }
      : undefined;

  const folderText = !canPickFolder
    ? 'This browser cannot save to a folder. Use Chrome, Edge or the desktop app for that.'
    : pickedFolder
      ? `You chose ${hostText(pickedFolder, sentTokens)}.`
      : 'You choose the folder after you press Clone. The browser asks for permission again in a new session.';
  const anotherFolder = pickedFolder && values.place === 'folder' && (
    <Box>
      <Button
        type="button"
        variant="text"
        disabled={locked}
        onClick={() => {
          setPickedFolder(undefined);
          // The button goes away, so the focus needs a new place.
          moveFocus('place');
        }}
      >
        Choose another folder
      </Button>
    </Box>
  );

  const mainText = () => {
    if (work) return workingText;
    if (partial) {
      const { missing } = partial.created;
      return partial.stopped || missing === 'files'
        ? 'Finish clone'
        : `Retry ${lastSteps[missing]}`;
    }
    return alertFailure ? 'Try again' : 'Clone';
  };

  return (
    <>
      <ModalDialog
        testId="clone-dialog"
        title="Clone a project"
        buttons={[]}
        maxWidth="sm"
        // The shared dialog hides what does not fit, so the form scrolls.
        sxProps={{ overflowY: 'auto' }}
        dialogProps={{
          open: true,
          fullWidth: true,
          sx: dialogSx,
          transitionDuration: reducedMotion ? 0 : undefined,
          onClose: (_event: object, reason: string) => {
            // A click beside the dialog is easily made by mistake and would
            // drop what was typed, so only Escape cancels.
            if (reason === 'escapeKeyDown' && !work) onClose();
          },
        }}
      >
        <Box
          component="form"
          ref={formRef}
          noValidate
          onSubmit={submit}
          aria-busy={Boolean(work)}
          sx={{ px: { xs: 1, sm: 3 }, pb: 3, overflowWrap: 'anywhere' }}
        >
          <Stack spacing={2}>
            <Typography>
              Copies a Git repository from a server, with its history.
            </Typography>
            {textField('url', 'Repository URL', values.url, changeUrl, {
              required: true,
              autoFocus: true,
              placeholder: 'https://example.com/course.git',
              onBlur: suggestName,
            })}
            {textField(
              'name',
              'Project name',
              values.name,
              (name) => change({ ...values, name }),
              {
                required: true,
                // The folder stays in view beside an error, because it is what
                // the name is compared by.
                detail: folderName && `Folder: ${folderName}`,
              },
            )}

            {host.kind === 'desktop' ? (
              <Typography color="text.secondary">
                {folderName
                  ? `Saved in your RapidCMI5 folder as ${folderName}.`
                  : 'Saved in your RapidCMI5 folder.'}
              </Typography>
            ) : browserSentence === undefined ? (
              <Box>
                <Typography
                  color="text.secondary"
                  tabIndex={-1}
                  data-focus="place"
                  sx={focusRingSx}
                >
                  {folderText}
                </Typography>
                {anotherFolder}
              </Box>
            ) : (
              <FormControl
                required
                disabled={locked}
                error={Boolean(problems.place)}
                data-focus="place"
              >
                <FormLabel id={`${idPrefix}place`}>Where</FormLabel>
                <RadioGroup
                  aria-labelledby={`${idPrefix}place`}
                  aria-describedby={problems.place ? placeProblemId : undefined}
                  aria-invalid={problems.place ? true : undefined}
                  value={values.place}
                  onChange={(_event, place) => {
                    // Choosing again also means picking the folder again.
                    setPickedFolder(undefined);
                    change({
                      ...values,
                      place: place === 'folder' ? 'folder' : 'browser',
                    });
                  }}
                >
                  <Choice
                    value="folder"
                    title="In a folder on this computer"
                    text={folderText}
                    disabled={locked || !canPickFolder}
                  />
                  <Choice
                    value="browser"
                    title="In this browser only"
                    text={browserSentence}
                    disabled={locked}
                  />
                </RadioGroup>
                {anotherFolder}
                {problems.place && (
                  <FormHelperText id={placeProblemId}>
                    {problems.place}
                  </FormHelperText>
                )}
              </FormControl>
            )}

            <Box>
              <Button
                type="button"
                variant="text"
                aria-expanded={advancedOpen}
                aria-controls={advancedId}
                startIcon={
                  advancedOpen ? <ExpandMoreIcon /> : <ChevronRightIcon />
                }
                onClick={() => setAdvancedOpen(!advancedOpen)}
              >
                Advanced
              </Button>
              {/* The fields stay mounted, so closing Advanced keeps them. */}
              <Stack
                id={advancedId}
                role="group"
                aria-label="Advanced"
                spacing={2}
                sx={{ pt: 1, display: advancedOpen ? undefined : 'none' }}
              >
                {textField(
                  'branch',
                  'Branch',
                  values.branch,
                  (branch) => change({ ...values, branch }),
                  { hint: 'Leave it empty to use the default branch.' },
                )}

                <Typography variant="h6" component="h3">
                  Sign-in
                </Typography>
                <Typography color="text.secondary">
                  Needed only when the server asks for it.
                </Typography>
                {textField(
                  'signInUser',
                  'User name',
                  signIn.user,
                  (user) => changeSignIn({ user }),
                  {
                    disabled: signInLocked,
                    hint: signInHint,
                  },
                )}
                {textField(
                  'signInPassword',
                  'Personal access token',
                  signIn.password,
                  (password) => changeSignIn({ password }),
                  {
                    disabled: signInLocked,
                    type: 'password',
                  },
                )}
                {offerRememberSignIn && (
                  <FormControlLabel
                    control={<Checkbox />}
                    label="Remember for this server"
                    checked={values.rememberSignIn}
                    disabled={signInLocked || !canRememberSignIn(values)}
                    onChange={(_event, rememberSignIn) =>
                      change({ ...values, rememberSignIn })
                    }
                  />
                )}
                <Box>
                  <Button
                    type="button"
                    variant="text"
                    onClick={() => setHelpOpen(true)}
                  >
                    How to get an access token
                  </Button>
                </Box>

                <Typography variant="h6" component="h3">
                  Commit author
                </Typography>
                <Typography color="text.secondary">
                  {requireCommitAuthor
                    ? 'Git keeps a name and an email with every commit.'
                    : 'Optional. An empty name or email is asked at the first commit.'}
                </Typography>
                {textField(
                  'authorName',
                  'Author name',
                  values.authorName,
                  (authorName) => {
                    change({ ...values, authorName });
                    setTypedAuthor((typed) => ({ ...typed, name: true }));
                  },
                  { required: requireCommitAuthor },
                )}
                {textField(
                  'authorEmail',
                  'Author email',
                  values.authorEmail,
                  (authorEmail) => {
                    change({ ...values, authorEmail });
                    setTypedAuthor((typed) => ({ ...typed, email: true }));
                  },
                  { required: requireCommitAuthor },
                )}
                <FormControlLabel
                  control={<Checkbox />}
                  label="Remember as my Git account"
                  checked={values.rememberAuthor}
                  disabled={locked || !canRememberAuthor(values)}
                  onChange={(_event, rememberAuthor) =>
                    change({ ...values, rememberAuthor })
                  }
                />
                {onOpenGitAccount && (
                  <Box>
                    <Button
                      type="button"
                      variant="text"
                      disabled={locked}
                      onClick={onOpenGitAccount}
                    >
                      Open Git account settings
                    </Button>
                  </Box>
                )}

                <Typography variant="h6" component="h3">
                  History
                </Typography>
                <Box>
                  <FormControlLabel
                    control={
                      <Checkbox
                        slotProps={{
                          input: { 'aria-describedby': `${idPrefix}shallow` },
                        }}
                      />
                    }
                    label="Shallow clone"
                    checked={values.shallow}
                    disabled={locked}
                    onChange={(_event, shallow) =>
                      change({ ...values, shallow })
                    }
                  />
                  <FormHelperText id={`${idPrefix}shallow`}>
                    Gets only the most recent history, which is faster for a
                    large repository.
                  </FormHelperText>
                </Box>
              </Stack>
            </Box>

            <Box sx={{ display: statusText ? undefined : 'none' }}>
              <Typography
                role="status"
                tabIndex={-1}
                data-focus="status"
                sx={focusRingSx}
              >
                {statusText}
              </Typography>
              {/* The count stays out of the live region, which would read every change of it. */}
              {counted && (
                <>
                  <Typography color="text.secondary">
                    {countText(counted)}
                  </Typography>
                  {counted.total && (
                    <LinearProgress
                      variant="determinate"
                      aria-label="Files received"
                      value={Math.min(
                        100,
                        Math.round((100 * counted.done) / counted.total),
                      )}
                    />
                  )}
                </>
              )}
            </Box>

            {hasAlert && (
              <Alert
                id={messageId}
                tabIndex={-1}
                data-focus="message"
                sx={focusRingSx}
                severity={
                  partial?.stopped || !(partial || alertFailure)
                    ? 'warning'
                    : 'error'
                }
              >
                {partMessage && <Typography>{partMessage}</Typography>}
                {alertFailure && !partial && (
                  <Typography>{alertFailure.message}</Typography>
                )}
                {leftAt && (
                  <Typography>
                    Some files may be left at {hostText(leftAt, sentTokens)}.
                    Check them before you try again.
                  </Typography>
                )}
              </Alert>
            )}

            <Stack
              direction="row"
              useFlexGap
              spacing={1}
              sx={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}
            >
              {(!work || onStop) && (
                <ButtonModalCancelUi
                  disabled={work?.stopping}
                  onClick={work ? stop : onClose}
                >
                  {partial && !work ? 'Close' : 'Cancel'}
                </ButtonModalCancelUi>
              )}
              <ButtonModalMainUi
                type="submit"
                data-focus="main"
                startIcon={undefined}
                disabled={Boolean(work) || hasNoPlace}
                aria-describedby={hasAlert ? messageId : undefined}
                sx={{ px: 2 }}
              >
                {mainText()}
              </ButtonModalMainUi>
            </Stack>
          </Stack>
        </Box>
      </ModalDialog>

      {helpOpen && (
        <ReducedMotionTheme>
          <ProjectHelpDialog topic="clone" onClose={() => setHelpOpen(false)} />
        </ReducedMotionTheme>
      )}
    </>
  );
}
