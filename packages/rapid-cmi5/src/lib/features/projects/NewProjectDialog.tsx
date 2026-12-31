import { FormEvent, useEffect, useId, useRef, useState } from 'react';
import Alert from '@mui/material/Alert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Checkbox from '@mui/material/Checkbox';
import FormControl from '@mui/material/FormControl';
import FormControlLabel from '@mui/material/FormControlLabel';
import FormHelperText from '@mui/material/FormHelperText';
import FormLabel from '@mui/material/FormLabel';
import Radio from '@mui/material/Radio';
import RadioGroup from '@mui/material/RadioGroup';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import useMediaQuery from '@mui/material/useMediaQuery';
import { ChevronDown, ChevronRight } from 'lucide-react';
import {
  ButtonModalCancelUi,
  projectsLayout as layout,
  controlSizes,
  ButtonModalMainUi,
  FileUpload,
  ModalDialog,
  TextFieldMainUi,
} from '@rapid-cmi5/ui';
import {
  canRememberAuthor,
  canRememberSignIn,
  isAdvancedField as advancedField,
  NewProjectChecks,
  NewProjectField,
  newProjectFields,
  NewProjectPlace,
  newProjectProblems,
  NewProjectProblems,
  NewProjectRequest,
  newProjectRequest,
  NewProjectValues,
  remoteOrigin,
  withoutStaleConsent,
} from './newProjectForm';
import { projectFolderName, projectNameFromUrl } from './projectName';

/** The app the dialog runs in, which decides where a project can be kept. */
export type NewProjectHost =
  | {
      kind: 'web';
      canPickFolder: boolean;
      /**
       * What browser storage means for the author, in the words used on every
       * screen. Left out while the app keeps no project in the browser.
       */
      browserSentence?: string;
    }
  | { kind: 'desktop' };

export type NewProjectStep = 'folder' | 'course' | 'opening';

/** Returns the place that a chosen one stands for with what the host offers. */
export function offeredPlace(
  host: NewProjectHost,
  chosen: NewProjectPlace,
): NewProjectPlace {
  if (host.kind === 'desktop') return 'desktop';
  if (host.browserSentence === undefined) return 'folder';
  return host.canPickFolder && chosen !== 'browser' ? 'folder' : 'browser';
}

/** A project that exists only in part, and the step that is still missing. */
export interface CreatedProject {
  name: string;
  /** The folder or browser storage that holds it, as the author knows it. */
  place: string;
  missing: 'course' | 'staging' | 'opening';
  canOpen: boolean;
}

export type NewProjectOutcome =
  | { kind: 'done' }
  | { kind: 'cancelled' | 'superseded'; created?: CreatedProject }
  | {
      kind: 'failed';
      message: string;
      field?: NewProjectField;
      created?: CreatedProject;
      /** Where files may remain when the clean up failed or is uncertain. */
      leftAt?: string;
    };

/** What the check of a package found. It counts only for the file it names. */
export type PackageResult = { file: File } & (
  | {
      kind: 'ready';
      archivedCourseId: string;
      /** The course that already has this ID in the project. */
      existingCourse?: string;
    }
  | { kind: 'refused'; message: string }
);

export interface NewProjectDialogProps {
  open: boolean;
  host: NewProjectHost;
  checks: NewProjectChecks;
  /** A new and unique course ID, which the author can change. */
  suggestedCourseId: string;
  /** Fills the author that was not typed, also when it changes later. */
  gitAccount?: { name: string; email: string };
  /** The result for the package given to onChoosePackage, once it is known. */
  packageResult?: PackageResult;
  /**
   * Asks for a check of this package, which reads it and writes nothing.
   * Without it every project starts with a blank course.
   */
  onChoosePackage?: (file: File) => void;
  /** Starts at once, inside the click or key press that a folder picker needs. */
  onCreate: (
    request: NewProjectRequest,
    onStep: (step: NewProjectStep) => void,
  ) => Promise<NewProjectOutcome>;
  /**
   * Repeats only the missing step, in the same folder. A host needs this and
   * onOpenAsItIs only when its outcomes name a project created in part.
   */
  onRetry?: (
    created: CreatedProject,
    onStep: (step: NewProjectStep) => void,
  ) => Promise<NewProjectOutcome>;
  onOpenAsItIs?: (created: CreatedProject) => Promise<NewProjectOutcome>;
  /**
   * Asks the running create to stop. Its outcome says what was written.
   * Without it a running create cannot be cancelled, so the host must always
   * settle the promise that it returned.
   */
  onStop?: () => void;
  /** Without it the dialog offers no way to the Git account settings. */
  onOpenGitAccount?: () => void;
  /**
   * Set when the app can keep a sign-in. Creating contacts no server, so
   * without it the dialog asks for no sign-in at all.
   */
  offerRememberSignIn?: boolean;
  /**
   * Refuses an empty commit author. A host sets it while its first commit does
   * not ask for a missing author yet.
   */
  requireCommitAuthor?: boolean;
  /** Called after a cancel and after the project opened. */
  onClose: () => void;
}

/** Finds what takes the focus in a field: the choice made, or its first control. */
export function focusableIn(field: HTMLElement): HTMLElement | null {
  return field.matches('[tabindex], button')
    ? field
    : (field.querySelector<HTMLElement>('input:checked:enabled') ??
        // MUI measures a field of several lines with a hidden copy of it.
        field.querySelector<HTMLElement>(
          'button:enabled, input:enabled:not([type="file"]), textarea:enabled:not([aria-hidden])',
        ));
}

type FocusTarget = NewProjectField | 'main' | 'status';

const stepTexts: Record<NewProjectStep, string> = {
  folder: 'Preparing the folder.',
  course: 'Writing the course.',
  opening: 'Opening the project.',
};

const missingTexts: Record<
  CreatedProject['missing'],
  { failed: (place: string) => string; holds: string }
> = {
  course: {
    failed: (place) =>
      `The project folder was created at ${place}, but its course could not be written.`,
    holds: 'the project folder without a complete course',
  },
  staging: {
    failed: (place) =>
      `The project and its course were written to ${place}, but the files were not staged in Git.`,
    holds: 'the project and its course, not yet staged in Git',
  },
  opening: {
    failed: (place) =>
      `The project was written to ${place}, but it could not be opened.`,
    holds: 'the whole project, not yet opened',
  },
};

/**
 * Lets a dialog shrink to a narrow or enlarged screen, and holds every part of
 * it still when the device asks for less motion.
 */
export const dialogSx = {
  '& .MuiDialog-paper': { minWidth: 0 },
  '@media (prefers-reduced-motion: reduce)': {
    '& *': { transition: 'none !important', animation: 'none !important' },
  },
};

/**
 * The project name is required. The first course can share its name.
 * Each opening starts with a fresh form, and closing drops every late answer.
 */
export function NewProjectDialog({ open, ...props }: NewProjectDialogProps) {
  return open ? <OpenNewProjectDialog {...props} /> : null;
}

function OpenNewProjectDialog({
  host,
  checks,
  suggestedCourseId,
  gitAccount,
  packageResult,
  onChoosePackage,
  onCreate,
  onRetry,
  onOpenAsItIs,
  onStop,
  onOpenGitAccount,
  offerRememberSignIn = false,
  requireCommitAuthor = false,
  onClose,
}: Omit<NewProjectDialogProps, 'open'>) {
  // Saving an account must not move a focused field into Advanced.
  const [showAuthor] = useState(
    () =>
      requireCommitAuthor &&
      (!gitAccount?.name.trim() || !gitAccount?.email.trim()),
  );
  const isAdvancedField = (field: NewProjectField) =>
    advancedField(field) &&
    !(showAuthor && (field === 'authorName' || field === 'authorEmail'));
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
  const folderText = canPickFolder
    ? 'You choose the folder after you press Create project. The browser asks for permission again in a new session.'
    : 'This browser cannot save to a folder. Use Chrome, Edge or the desktop app for that.';

  const [values, setValues] = useState<NewProjectValues>({
    name: '',
    place: offeredPlace(host, 'folder'),
    start: 'blank',
    packageFile: undefined,
    courseName: '',
    lessonName: 'Lesson 1',
    description: '',
    courseId: suggestedCourseId,
    branch: 'main',
    authorName: gitAccount?.name ?? '',
    authorEmail: gitAccount?.email ?? '',
    rememberAuthor: false,
    remoteUrl: '',
    remoteUser: '',
    remotePassword: '',
    rememberSignIn: false,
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
  const [signInCleared, setSignInCleared] = useState(false);
  const [work, setWork] = useState<{
    step?: NewProjectStep;
    stopping: boolean;
  }>();
  const [askingCourseId, setAskingCourseId] = useState(false);
  const [failure, setFailure] =
    useState<Extract<NewProjectOutcome, { kind: 'failed' }>>();
  // This stays in view while the author corrects a field, until the next try.
  const [leftAt, setLeftAt] = useState<string>();
  const [partial, setPartial] = useState<{
    created: CreatedProject;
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
  const folderName = projectFolderName(values.name);
  const { packageFile } = values;
  // A result for another file says nothing about this one, and one that arrives
  // late does not take away the result that this file already has.
  const [keptResult, setKeptResult] = useState<PackageResult>();
  if (
    packageFile &&
    packageResult?.file === packageFile &&
    packageResult !== keptResult
  ) {
    setKeptResult(packageResult);
  }
  const checked = keptResult?.file === packageFile ? keptResult : undefined;

  // The host can take a switch away while the dialog is open. The form then
  // drops what it held for it, so that no check or request goes by a choice
  // that the author can no longer see.
  const place = offeredPlace(host, values.place);
  if (place !== values.place) {
    setValues((current) => ({ ...current, place }));
  }
  const holdsSignIn = Boolean(
    values.remoteUser ||
      values.remotePassword ||
      values.rememberSignIn ||
      signInCleared,
  );
  if (!offerRememberSignIn && holdsSignIn) {
    setSignInCleared(false);
    setValues((current) => ({
      ...current,
      remoteUser: '',
      remotePassword: '',
      rememberSignIn: false,
    }));
  }
  if (!onChoosePackage && (packageFile || values.start === 'package')) {
    setKeptResult(undefined);
    setAskingCourseId(false);
    setValues((current) => ({
      ...current,
      start: 'blank',
      packageFile: undefined,
    }));
  }
  // The answer to the question would create, so it goes with the last place.
  if (hasNoPlace && askingCourseId) setAskingCourseId(false);
  const notZip = Boolean(
    packageFile && !packageFile.name.toLowerCase().endsWith('.zip'),
  );
  const packageProblem = notZip
    ? 'Choose a .zip file.'
    : checked?.kind === 'refused'
      ? checked.message
      : undefined;
  const isChecking = Boolean(packageFile && !notZip && !checked);

  const problemsOf = (current: NewProjectValues): NewProjectProblems => {
    const found = newProjectProblems(current, {
      ...checks,
      requireCommitAuthor,
    });
    if (current.start === 'package' && packageProblem) {
      found.packageFile = packageProblem;
    } else if (current.start === 'package' && isChecking) {
      found.packageFile =
        'Wait until the package is checked, then create the project.';
    }
    return found;
  };

  // Some fields are not part of every form, and a project that exists in part
  // cannot be changed here. A failure of such a field is shown as a message.
  const fieldOf = (
    outcome: Extract<NewProjectOutcome, { kind: 'failed' }> | undefined,
  ): NewProjectField | undefined => {
    const field = outcome?.field;
    if (!field || outcome.created || partial) return undefined;
    if (field === 'place') {
      return browserSentence === undefined ? undefined : field;
    }
    if (field === 'remoteUser' || field === 'remotePassword') {
      return offerRememberSignIn ? field : undefined;
    }
    if (field === 'packageFile') {
      return values.start === 'package' ? field : undefined;
    }
    if (field === 'lessonName' || field === 'courseId') {
      return values.start === 'blank' ? field : undefined;
    }
    return field;
  };
  const failedField = fieldOf(failure);

  const problems: NewProjectProblems = submitted ? problemsOf(values) : {};
  if (packageProblem) problems.packageFile = packageProblem;
  if (failure && failedField) problems[failedField] = failure.message;

  const change = (changed: Partial<NewProjectValues>) => {
    setValues((current) =>
      withoutStaleConsent({ ...current, ...changed }, checks),
    );
    setTypedAuthor(({ name, email }) => ({
      name: name || changed.authorName !== undefined,
      email: email || changed.authorEmail !== undefined,
    }));
    setFailure(undefined);
  };

  const changeRemoteUrl = (remoteUrl: string) => {
    // A sign-in belongs to one server, so it never moves on to another one.
    const moved =
      values.remotePassword !== '' &&
      remoteOrigin(remoteUrl, checks) !==
        remoteOrigin(values.remoteUrl, checks);
    if (moved) setSignInCleared(true);
    change(moved ? { remoteUrl, remotePassword: '' } : { remoteUrl });
  };

  const nameOrSuggestion = () =>
    values.name.trim() ? values.name : projectNameFromUrl(values.remoteUrl);
  const suggestName = () => {
    const name = nameOrSuggestion();
    if (name !== values.name) change({ name });
  };

  const choosePackage = (file: File) => {
    change({ packageFile: file });
    if (file.name.toLowerCase().endsWith('.zip')) onChoosePackage?.(file);
  };

  const showOutcome = (outcome: NewProjectOutcome) => {
    switch (outcome.kind) {
      case 'done':
        onClose();
        return;
      case 'cancelled':
      case 'superseded':
        if (outcome.created) {
          setPartial({ created: outcome.created, stopped: true });
        }
        if (outcome.kind === 'cancelled') moveFocus('main');
        return;
      case 'failed': {
        const field = fieldOf(outcome);
        setFailure(outcome);
        setLeftAt(outcome.leftAt);
        // A retry that failed without a report leaves the known part in place.
        setPartial((known) => {
          const created = outcome.created ?? known?.created;
          return created && { created, stopped: false };
        });
        if (field && isAdvancedField(field)) setAdvancedOpen(true);
        moveFocus(field ?? 'main');
      }
    }
  };

  const run = (
    start: (
      onStep: (step: NewProjectStep) => void,
    ) => Promise<NewProjectOutcome>,
  ) => {
    if (runningRef.current) return;
    runningRef.current = true;
    runRef.current += 1;
    const current = runRef.current;
    const isCurrent = () => current === runRef.current;
    const finish = (outcome: NewProjectOutcome) => {
      if (!isCurrent()) return;
      runningRef.current = false;
      setWork(undefined);
      showOutcome(outcome);
    };
    setFailure(undefined);
    setLeftAt(undefined);
    setWork({ stopping: false });
    moveFocus('status');
    // The call starts inside this event, because a folder picker needs that.
    new Promise<NewProjectOutcome>((resolve) => {
      resolve(
        start((step) => {
          if (isCurrent()) setWork((known) => known && { ...known, step });
        }),
      );
    }).then(finish, () =>
      finish({
        kind: 'failed',
        message:
          'Something went wrong, and it is not known what was written. Check the place of the project before you try again.',
      }),
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (runningRef.current || hasNoPlace) return;
    if (partial && onRetry) {
      const { created } = partial;
      run((onStep) => onRetry(created, onStep));
      return;
    }
    setSubmitted(true);
    // Enter in the URL creates before the field is left, so it suggests here too.
    const complete = { ...values, name: nameOrSuggestion() };
    suggestName();
    const found = problemsOf(complete);
    const first = newProjectFields.find((field) => found[field]);
    if (first) {
      if (newProjectFields.some((f) => found[f] && isAdvancedField(f))) {
        setAdvancedOpen(true);
      }
      moveFocus(first);
      return;
    }
    if (
      values.start === 'package' &&
      checked?.kind === 'ready' &&
      checked.existingCourse !== undefined
    ) {
      setAskingCourseId(true);
      return;
    }
    run((onStep) => onCreate(newProjectRequest(complete, checks), onStep));
  };

  const answerCourseId = (useNewId: boolean) => {
    setAskingCourseId(false);
    if (!useNewId || !packageFile || hasNoPlace) return;
    const request: NewProjectRequest = {
      ...newProjectRequest(values, checks),
      start: { kind: 'package', file: packageFile, courseId: 'new' },
    };
    run((onStep) => onCreate(request, onStep));
  };

  const stop = () => {
    setWork((known) => known && { ...known, stopping: true });
    moveFocus('status');
    onStop?.();
  };

  const textField = (
    field: Exclude<NewProjectField, 'place' | 'packageFile'>,
    label: string,
    more: {
      hint?: string;
      detail?: string;
      required?: boolean;
      autoFocus?: boolean;
      placeholder?: string;
      type?: string;
      autoComplete?: string;
      multiline?: boolean;
      onBlur?: () => void;
      onChange?: (value: string) => void;
    } = {},
  ) => {
    const { hint, detail, onChange, ...fieldProps } = more;
    const message = problems[field] ?? hint;
    return (
      <Box data-focus={field}>
        <TextFieldMainUi
          {...fieldProps}
          id={`${idPrefix}${field}`}
          label={label}
          stacked
          optional={field === 'courseName'}
          defaultValue={values[field]}
          disabled={locked}
          error={Boolean(problems[field])}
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
          onChange={onChange ?? ((value: string) => change({ [field]: value }))}
        />
      </Box>
    );
  };

  const authorFields = (
    <>
      <Typography variant="h6" component="h3">
        Commit author
      </Typography>
      <Typography color="text.secondary">
        {requireCommitAuthor
          ? 'Git keeps a name and an email with every commit.'
          : 'Optional. An empty name or email is asked at the first commit.'}
      </Typography>
      {textField('authorName', 'Author name', {
        required: requireCommitAuthor,
      })}
      {textField('authorEmail', 'Author email', {
        required: requireCommitAuthor,
      })}
      <FormControlLabel
        control={<Checkbox />}
        label="Remember as my Git account"
        checked={values.rememberAuthor}
        disabled={locked || !canRememberAuthor(values)}
        onChange={(_event, rememberAuthor) => change({ rememberAuthor })}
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
    </>
  );
  const placeProblemId = `${idPrefix}place-problem`;
  const packageProblemId = `${idPrefix}package-problem`;
  const advancedId = `${idPrefix}advanced`;
  const messageId = `${idPrefix}message`;
  const alertFailure = failedField ? undefined : failure;
  const hasAlert = Boolean(!work && (partial || alertFailure || leftAt));
  const partialText = partial && missingTexts[partial.created.missing];

  const statusText = !work
    ? ''
    : work.stopping
      ? 'Stopping. The current step has to finish first.'
      : `Creating… ${work.step ? stepTexts[work.step] : ''}`.trim();

  return (
    <>
      <ModalDialog
        inset
        testId="new-project-dialog"
        title="New project"
        buttons={[]}
        hideCloseButton={!!work}
        compact
        onDismiss={work || partial ? undefined : onClose}
        dialogProps={{
          open: true,
          fullWidth: true,
          sx: [dialogSx, layout.placeholder],
          transitionDuration: reducedMotion ? 0 : undefined,
          slotProps: {
            transition: {
              onEntered: (container) => {
                // The focus trap may have claimed the container after autofocus.
                if (document.activeElement === container) moveFocus('name');
              },
            },
          },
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
          sx={{ pb: 3, overflowWrap: 'anywhere' }}
        >
          <Stack spacing={2}>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={layout.introduction}
            >
              A project is a folder that holds your courses and their files.
              {values.start === 'blank' &&
                ' Start with one lesson and a blank slide. Type or paste right into the slide.'}
            </Typography>
            {textField('name', 'Project name', {
              required: true,
              autoFocus: true,
              placeholder: 'e.g. Network essentials',
              // The folder stays in view beside an error, because it is what
              // the name is compared by.
              detail: folderName && `Folder: ${folderName}`,
            })}

            {textField('courseName', 'First course name', {
              placeholder: 'Same as project name',
            })}
            {host.kind === 'desktop' || browserSentence === undefined ? (
              <Alert severity="info" role="note" sx={layout.note}>
                {host.kind !== 'desktop'
                  ? folderText
                  : folderName
                    ? `Saved in your RapidCMI5 folder as ${folderName}.`
                    : 'Saved in your RapidCMI5 folder.'}
              </Alert>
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
                  onChange={(_event, place) =>
                    change({ place: place === 'folder' ? 'folder' : 'browser' })
                  }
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
                {problems.place && (
                  <FormHelperText id={placeProblemId}>
                    {problems.place}
                  </FormHelperText>
                )}
              </FormControl>
            )}

            {showAuthor && authorFields}
            <Box>
              <Button
                type="button"
                variant="text"
                aria-expanded={advancedOpen}
                aria-controls={advancedId}
                startIcon={
                  advancedOpen ? (
                    <ChevronDown size={controlSizes.icon} />
                  ) : (
                    <ChevronRight size={controlSizes.icon} />
                  )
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
                {onChoosePackage && (
                  <>
                    <FormControl disabled={locked}>
                      <FormLabel id={`${idPrefix}start`}>Start from</FormLabel>
                      <RadioGroup
                        aria-labelledby={`${idPrefix}start`}
                        value={values.start}
                        onChange={(_event, start) =>
                          change({
                            start: start === 'package' ? start : 'blank',
                          })
                        }
                      >
                        <Choice
                          value="blank"
                          title="Blank course"
                          disabled={locked}
                        />
                        <Choice
                          value="package"
                          title="A course package (.zip)"
                          disabled={locked}
                        />
                      </RadioGroup>
                    </FormControl>
                    <Box
                      role="group"
                      aria-label="Course package"
                      aria-describedby={packageProblemId}
                      data-focus="packageFile"
                      sx={{
                        display:
                          values.start === 'package' ? undefined : 'none',
                      }}
                    >
                      <FileUpload
                        buttonEmphasis={false}
                        buttonTitle={
                          values.packageFile
                            ? 'Choose another file'
                            : 'Choose a file'
                        }
                        enabled={!locked}
                        fileTypes=".zip"
                        noFileSelectedMessage="No package chosen"
                        testId={`${idPrefix}package`}
                        onFileSelected={choosePackage}
                      />
                      <FormHelperText
                        id={packageProblemId}
                        role="status"
                        error={Boolean(problems.packageFile)}
                      >
                        {isChecking
                          ? 'Checking the package…'
                          : problems.packageFile}
                      </FormHelperText>
                      {checked?.kind === 'ready' && (
                        <Typography>
                          Course ID in the package: {checked.archivedCourseId}
                        </Typography>
                      )}
                    </Box>
                  </>
                )}
                {values.start === 'blank' &&
                  textField('lessonName', 'First lesson name', {
                    required: true,
                  })}
                {textField('description', 'Description', { multiline: true })}
                {values.start === 'blank' &&
                  textField('courseId', 'Course ID', {
                    required: true,
                    hint: 'Learning platforms use this ID to track the course, so it has to be unique.',
                  })}
                {textField('branch', 'Branch', { required: true })}

                {!showAuthor && authorFields}
                <Typography variant="h6" component="h3">
                  Remote repository
                </Typography>
                <Typography color="text.secondary">
                  Optional. Needed only to push changes, and you can add it
                  later.
                </Typography>
                {textField('remoteUrl', 'Remote URL', {
                  placeholder: 'https://example.com/course.git',
                  onBlur: suggestName,
                  onChange: changeRemoteUrl,
                })}
                {offerRememberSignIn && (
                  <>
                    {textField('remoteUser', 'User name')}
                    {textField('remotePassword', 'Personal access token', {
                      type: 'password',
                      autoComplete: 'new-password',
                      hint: signInCleared
                        ? 'Cleared because the server changed. Enter the one for this server.'
                        : undefined,
                      onChange: (remotePassword) => {
                        setSignInCleared(false);
                        change({ remotePassword });
                      },
                    })}
                    <FormControlLabel
                      control={<Checkbox />}
                      label="Remember for this server"
                      checked={values.rememberSignIn}
                      disabled={locked || !canRememberSignIn(values, checks)}
                      onChange={(_event, rememberSignIn) =>
                        change({ rememberSignIn })
                      }
                    />
                  </>
                )}
              </Stack>
            </Box>

            <Typography
              role="status"
              tabIndex={-1}
              data-focus="status"
              sx={{ display: statusText ? undefined : 'none' }}
            >
              {statusText}
            </Typography>

            {hasAlert && (
              <Alert
                id={messageId}
                severity={
                  partial?.stopped || !(partial || alertFailure)
                    ? 'warning'
                    : 'error'
                }
              >
                {partial && partialText && (
                  <Typography>
                    {partial.stopped
                      ? `Stopped. ${partial.created.name} at ${partial.created.place} holds ${partialText.holds}.`
                      : partialText.failed(partial.created.place)}
                  </Typography>
                )}
                {alertFailure && (
                  <Typography>{alertFailure.message}</Typography>
                )}
                {leftAt && (
                  <Typography>
                    Some files may be left at {leftAt}. Check them before you
                    try again.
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
                  sx={layout.cancel}
                  disabled={work?.stopping}
                  onClick={work ? stop : onClose}
                >
                  {partial && !work ? 'Close' : 'Cancel'}
                </ButtonModalCancelUi>
              )}
              {partial?.stopped && partial.created.canOpen && onOpenAsItIs && (
                <ButtonModalCancelUi
                  disabled={Boolean(work)}
                  onClick={() => {
                    const { created } = partial;
                    run(() => onOpenAsItIs(created));
                  }}
                >
                  Open it as it is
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
                {work
                  ? 'Creating…'
                  : partial?.stopped
                    ? 'Finish'
                    : failure
                      ? 'Try again'
                      : 'Create project'}
              </ButtonModalMainUi>
            </Stack>
          </Stack>
        </Box>
      </ModalDialog>

      {askingCourseId &&
        checked?.kind === 'ready' &&
        checked.existingCourse !== undefined && (
          <CourseIdQuestion
            archivedCourseId={checked.archivedCourseId}
            existingCourse={checked.existingCourse}
            reducedMotion={reducedMotion}
            onAnswer={answerCourseId}
          />
        )}
    </>
  );
}

/** One radio choice with the sentence that explains it. */
export function Choice({
  value,
  title,
  text,
  disabled,
}: {
  value: string;
  title: string;
  text?: string;
  disabled: boolean;
}) {
  return (
    <FormControlLabel
      value={value}
      disabled={disabled}
      control={<Radio />}
      sx={{ alignItems: 'flex-start' }}
      label={
        <Box sx={{ pt: 1 }}>
          <Typography>{title}</Typography>
          {text && (
            <Typography variant="body2" color="text.secondary">
              {text}
            </Typography>
          )}
        </Box>
      }
    />
  );
}

/** Asks what to do with a course ID that the project already has. */
function CourseIdQuestion({
  archivedCourseId,
  existingCourse,
  reducedMotion,
  onAnswer,
}: {
  archivedCourseId: string;
  existingCourse: string;
  reducedMotion: boolean;
  onAnswer: (useNewId: boolean) => void;
}) {
  return (
    <ModalDialog
      inset
      testId="course-id-question"
      title="This course ID is already used"
      buttons={[]}
      maxWidth="sm"
      sxProps={{ overflowY: 'auto' }}
      dialogProps={{
        open: true,
        sx: dialogSx,
        transitionDuration: reducedMotion ? 0 : undefined,
        onClose: (_event: object, reason: string) => {
          if (reason === 'escapeKeyDown') onAnswer(false);
        },
      }}
    >
      <Stack spacing={2} sx={{ pb: 3, overflowWrap: 'anywhere' }}>
        <Typography>
          The course “{existingCourse}” in this project has the ID{' '}
          {archivedCourseId}. Nothing has been written yet, and the existing
          course stays as it is.
        </Typography>
        <Typography>
          A new course ID also changes the block and lesson IDs that are made
          from it, so a learning platform treats the import as a different
          course.
        </Typography>
        <Stack
          direction="row"
          useFlexGap
          spacing={1}
          sx={{ justifyContent: 'flex-end', flexWrap: 'wrap' }}
        >
          <ButtonModalCancelUi onClick={() => onAnswer(false)}>
            Cancel
          </ButtonModalCancelUi>
          <ButtonModalMainUi
            startIcon={undefined}
            sx={{ px: 2 }}
            onClick={() => onAnswer(true)}
          >
            Use a new course ID
          </ButtonModalMainUi>
        </Stack>
      </Stack>
    </ModalDialog>
  );
}
