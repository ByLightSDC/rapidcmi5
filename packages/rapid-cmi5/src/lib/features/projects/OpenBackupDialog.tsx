import { useEffect, useId, useRef, useState } from 'react';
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
import Typography from '@mui/material/Typography';
import { FileUpload, TextFieldMainUi } from '@rapid-cmi5/ui';
import {
  ArchiveRefusal,
  ArchiveRefusedError,
  checkBackup,
  CheckedBackup,
} from './archiveChecks';
import { BackupDialogFrame } from './BackupDialogFrame';
import {
  freeProjectName,
  projectFolderName,
  projectNameProblem,
} from './projectName';
import { useSingleRun } from './useSingleRun';

export type RestorePlace = 'folder' | 'browser' | 'desktop';

export type RestoreStep = 'extracting' | 'opening';

export interface RestoreRequest {
  file: File;
  /** The folder of the new project, which is also its name. */
  name: string;
  place: RestorePlace;
  /** Only asked for a backup without history. */
  firstCommit: boolean;
}

/** A project that a restore left unfinished. */
export interface UnfinishedRestore {
  name: string;
  /** The folder or browser storage that holds it, as the author knows it. */
  place: string;
  parts: string[];
}

/** What the author has to know about a project that was restored. */
interface RestoreResult {
  kind: 'done';
  sameCourseIds: { courseId: string; project: string }[];
  /** Projects whose course IDs could not be read, so they were not compared. */
  notChecked: string[];
}

export type RestoreOutcome =
  | RestoreResult
  | { kind: 'cancelled'; created?: UnfinishedRestore }
  | {
      kind: 'failed';
      message: string;
      /** Where the author can change it. A failure of the file is a refusal. */
      field?: 'name' | 'place' | 'file';
      created?: UnfinishedRestore;
    };

type ReportStep = (step: RestoreStep) => void;

export interface OpenBackupDialogProps {
  host: { kind: 'web'; canPickFolder: boolean } | { kind: 'desktop' };
  /** Lists the names of the projects of a place. A list that is not complete has to reject. */
  loadTakenNames: (place: RestorePlace) => Promise<readonly string[]>;
  /** The free bytes of browser storage, or undefined when the browser does not say. */
  freeBrowserSpace: () => Promise<number | undefined>;
  /** Always makes a new project. A folder starts at once, inside the click its picker needs. */
  onRestore: (
    request: RestoreRequest,
    onStep: ReportStep,
  ) => Promise<RestoreOutcome>;
  /** Writes what is still missing into the same unfinished project. */
  onFinish: (
    created: UnfinishedRestore,
    onStep: ReportStep,
  ) => Promise<RestoreOutcome>;
  /** Asks the running restore to stop. Its outcome says what was written. */
  onStop: () => void;
  onClose: () => void;
}

const placeNames: Record<RestorePlace, string> = {
  folder: 'the folder you choose',
  browser: 'this browser',
  desktop: 'your RapidCMI5 folder',
};

const stepTexts: Record<RestoreStep, string> = {
  extracting: 'Extracting…',
  opening: 'Opening…',
};

/** Rounds a needed size up and a free one down, so the two never look equal by mistake. */
function sizeText(bytes: number, round = Math.ceil) {
  const units: [string, number][] = [
    ['GB', 1_000_000_000],
    ['MB', 1_000_000],
    ['KB', 1_000],
  ];
  const [unit, size] = units.find(([, size]) => bytes >= size) ?? units[2];
  return `${(round((bytes / size) * 10) / 10).toLocaleString('en')} ${unit}`;
}

function limitText({ limit, allowed }: ArchiveRefusal & { kind: 'too-large' }) {
  switch (limit) {
    case 'bytes':
      return sizeText(allowed);
    case 'entries':
      return `${allowed.toLocaleString('en')} files and folders`;
    case 'depth':
      return `${allowed} levels of folders`;
  }
}

function refusalText(refusal: ArchiveRefusal): string {
  switch (refusal.kind) {
    case 'too-large':
      return `This backup is larger than ${limitText(refusal)}.`;
    case 'not-a-zip':
    case 'not-a-backup':
      return 'Choose a RapidCMI5 project backup (.zip).';
    case 'newer-version':
      return 'This backup was made by a newer version of RapidCMI5. Update RapidCMI5, then open it again.';
    case 'manifest-unreadable':
      return "This backup's description can't be read.";
    case 'course-package':
      return 'This is a course package. To edit it, choose New project → Advanced → Start from a course package.';
    case 'unsafe-name':
      return "This backup contains file names RapidCMI5 can't use safely.";
    case 'outside-reference':
      return 'A course in this backup points to files outside the project.';
    default:
      return 'This backup is incomplete or damaged.';
  }
}

function backupSummary({ manifest, courses }: CheckedBackup) {
  const date = new Date(manifest.createdAt).toLocaleDateString();
  const count = `${courses.length} ${courses.length === 1 ? 'course' : 'courses'}`;
  const history = manifest.history ? 'with Git history' : 'without Git history';
  return `${manifest.projectName}, backed up ${date}. ${count}, ${history}.`;
}

type Phase =
  | { kind: 'choosing' }
  | { kind: 'checking' }
  | { kind: 'refused'; message: string; entry?: string }
  | { kind: 'ready'; file: File; backup: CheckedBackup }
  | RestoreResult
  | { kind: 'unfinished'; created: UnfinishedRestore; message: string };

type Names =
  | { kind: 'loading' }
  | { kind: 'failed' }
  | { kind: 'ready'; taken: readonly string[] };

type FocusTarget = 'file' | 'name' | 'place' | 'status';

/** Checks a project backup and restores it as a new project. */
export function OpenBackupDialog({
  host,
  loadTakenNames,
  freeBrowserSpace,
  onRestore,
  onFinish,
  onStop,
  onClose,
}: OpenBackupDialogProps) {
  const idPrefix = useId();
  const placeLabelId = `${idPrefix}-place`;
  const placeHelpId = `${idPrefix}-place-help`;
  const contentRef = useRef<HTMLDivElement>(null);
  const canChoosePlace = host.kind === 'web' && host.canPickFolder;

  const [phase, setPhase] = useState<Phase>({ kind: 'choosing' });
  const [place, setPlace] = useState<RestorePlace>(
    host.kind === 'desktop'
      ? 'desktop'
      : host.canPickFolder
        ? 'folder'
        : 'browser',
  );
  const [names, setNames] = useState<Names>({ kind: 'loading' });
  const [name, setName] = useState('');
  const [firstCommit, setFirstCommit] = useState(false);
  const [work, setWork] = useState<{
    step?: RestoreStep;
    isStopping: boolean;
  }>();
  const [failure, setFailure] = useState<{
    message: string;
    field?: 'name' | 'place' | 'file';
  }>();

  const runCheck = useSingleRun();
  const runRestore = useSingleRun();
  // The check of the free space comes before the restore, and a stop can arrive
  // while it runs.
  const isStopRequested = useRef(false);
  // Only the newest list of names counts, also when an older one answers later.
  const namesRequest = useRef(0);
  const checkAbort = useRef<AbortController>();
  useEffect(
    () => () => {
      namesRequest.current += 1;
      checkAbort.current?.abort();
    },
    [],
  );

  const [focusRequest, setFocusRequest] = useState<{ target: FocusTarget }>();
  useEffect(() => {
    if (!focusRequest) return;
    const part = contentRef.current?.querySelector<HTMLElement>(
      `[data-focus="${focusRequest.target}"]`,
    );
    if (focusRequest.target === 'status') {
      part?.focus();
      return;
    }
    // The shared file picker and fields take no focus themselves, only the
    // control inside them does. A group of choices is entered at the chosen one.
    const control =
      part?.querySelector<HTMLElement>('input:checked') ??
      part?.querySelector<HTMLElement>('button, input:not([type="file"])');
    control?.focus();
  }, [focusRequest]);
  const moveFocus = (target: FocusTarget) => setFocusRequest({ target });

  const loadNames = (newPlace: RestorePlace, wantedName?: string) => {
    namesRequest.current += 1;
    const request = namesRequest.current;
    setNames({ kind: 'loading' });
    loadTakenNames(newPlace).then(
      (taken) => {
        if (request !== namesRequest.current) return;
        setNames({ kind: 'ready', taken });
        if (wantedName !== undefined) {
          setName(freeProjectName(wantedName, taken, 'imported'));
        }
      },
      () => {
        if (request === namesRequest.current) setNames({ kind: 'failed' });
      },
    );
  };

  const [isNameTyped, setIsNameTyped] = useState(false);
  const loadNamesFor = (newPlace: RestorePlace, backup: CheckedBackup) =>
    loadNames(newPlace, isNameTyped ? undefined : backup.manifest.projectName);

  const chooseFile = (file: File) =>
    runCheck(
      () => {
        const abort = new AbortController();
        checkAbort.current = abort;
        setPhase({ kind: 'checking' });
        setFailure(undefined);
        moveFocus('status');
        return checkBackup(file, { signal: abort.signal });
      },
      (backup) => {
        setPhase({ kind: 'ready', file, backup });
        setIsNameTyped(false);
        setFirstCommit(false);
        loadNames(place, backup.manifest.projectName);
        moveFocus('status');
      },
      (error) => {
        const refusal =
          error instanceof ArchiveRefusedError ? error.refusal : undefined;
        setPhase({
          kind: 'refused',
          message: refusal
            ? refusalText(refusal)
            : "RapidCMI5 couldn't read this file. Check that it is still there and that you may open it.",
          entry: refusal && 'entry' in refusal ? refusal.entry : undefined,
        });
        moveFocus('file');
      },
    );

  const choosePlace = (newPlace: RestorePlace, backup: CheckedBackup) => {
    setPlace(newPlace);
    setFailure(undefined);
    loadNamesFor(newPlace, backup);
  };

  const showOutcome = (outcome: RestoreOutcome) => {
    setWork(undefined);
    if (outcome.kind === 'done') {
      if (outcome.sameCourseIds.length + outcome.notChecked.length === 0) {
        onClose();
        return;
      }
      setPhase(outcome);
      moveFocus('status');
      return;
    }
    const message = outcome.kind === 'failed' ? outcome.message : 'Stopped.';
    const { created } = outcome;
    if (created) {
      setPhase({ kind: 'unfinished', created, message });
      moveFocus('status');
    } else if (phase.kind === 'unfinished') {
      // An answer without a report leaves the known unfinished project in place.
      setPhase({ ...phase, message });
      moveFocus('status');
    } else if (outcome.kind === 'failed') {
      const { field } = outcome;
      setFailure({ message, field });
      moveFocus(
        field === 'place' && !canChoosePlace ? 'file' : (field ?? 'status'),
      );
    } else {
      moveFocus('name');
    }
  };

  const startRestore = (
    start: (onStep: ReportStep) => Promise<RestoreOutcome>,
  ) =>
    runRestore(
      () => {
        isStopRequested.current = false;
        setFailure(undefined);
        setWork({ isStopping: false });
        moveFocus('status');
        return start((step) => setWork((known) => known && { ...known, step }));
      },
      showOutcome,
      () =>
        showOutcome({
          kind: 'failed',
          message:
            'Something went wrong, and it is not known what was written. Check Recent projects before you try again.',
        }),
    );

  const restoreToBrowser = async (
    request: RestoreRequest,
    needed: number,
    onStep: ReportStep,
  ): Promise<RestoreOutcome> => {
    // Without an answer the restore goes on, and reports a full storage itself.
    const free = await freeBrowserSpace().catch(() => undefined);
    if (isStopRequested.current) return { kind: 'cancelled' };
    if (free !== undefined && needed > free) {
      return {
        kind: 'failed',
        field: 'file',
        message: `This backup needs ${sizeText(needed)}; this browser has ${sizeText(free, Math.floor)} left. No project was created.`,
      };
    }
    return onRestore(request, onStep);
  };

  const nameProblem =
    names.kind === 'ready' ? projectNameProblem(name, names.taken) : undefined;

  const restore = () => {
    if (phase.kind !== 'ready' || names.kind !== 'ready') return;
    if (nameProblem !== undefined) {
      moveFocus('name');
      return;
    }
    const { file, backup } = phase;
    const request: RestoreRequest = {
      file,
      name: projectFolderName(name),
      place,
      firstCommit: firstCommit && !backup.manifest.history,
    };
    startRestore((onStep) =>
      place === 'browser'
        ? restoreToBrowser(request, backup.expandedBytes, onStep)
        : onRestore(request, onStep),
    );
  };

  const cancel = () => {
    if (!work) {
      onClose();
    } else if (!work.isStopping) {
      isStopRequested.current = true;
      setWork({ ...work, isStopping: true });
      moveFocus('status');
      onStop();
    }
  };

  const handleButton = (button: string) => {
    if (button === 'Restore') restore();
    else if (button === 'Finish restoring' && phase.kind === 'unfinished') {
      const { created } = phase;
      startRestore((onStep) => onFinish(created, onStep));
    } else cancel();
  };

  const buttons = {
    choosing: ['Cancel', 'Restore'],
    checking: ['Cancel', 'Restore'],
    refused: ['Cancel', 'Restore'],
    ready: ['Cancel', 'Restore'],
    done: ['Continue'],
    unfinished: [work ? 'Cancel' : 'Close', 'Finish restoring'],
  }[phase.kind];
  const canSubmit =
    phase.kind === 'done' ||
    phase.kind === 'unfinished' ||
    (phase.kind === 'ready' && names.kind === 'ready');

  const statusText =
    phase.kind === 'checking'
      ? 'Checking…'
      : work?.isStopping
        ? 'Stopping after the current step…'
        : work?.step
          ? stepTexts[work.step]
          : work
            ? 'Starting…'
            : undefined;
  const placeFailure = failure?.field === 'place' ? failure.message : undefined;
  const nameError = failure?.field === 'name' ? failure.message : nameProblem;
  const folderName = projectFolderName(name);
  const folderText = folderName && `Folder: ${folderName}`;

  return (
    <BackupDialogFrame
      testId="open-backup-dialog"
      title={
        phase.kind === 'refused' || failure?.field === 'file'
          ? "Couldn't open backup"
          : phase.kind === 'done'
            ? 'Backup restored'
            : 'Open backup'
      }
      buttons={buttons}
      disabledButtons={work?.isStopping ? ['Cancel'] : []}
      disableSubmit={!canSubmit || Boolean(work)}
      onButton={handleButton}
      onEscape={() => {
        if (!work) onClose();
      }}
    >
      <Box
        ref={contentRef}
        sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}
      >
        {phase.kind !== 'done' && phase.kind !== 'unfinished' && (
          <>
            <Typography>
              A backup always becomes a new project. Your other projects stay as
              they are.
            </Typography>
            {phase.kind === 'refused' && (
              <Alert severity="error">
                {phase.message}
                {phase.entry !== undefined && (
                  <Box sx={{ my: 1 }}>Found at: {phase.entry}</Box>
                )}{' '}
                No project was created.
              </Alert>
            )}
            {failure?.field === 'file' && (
              <Alert severity="error">{failure.message}</Alert>
            )}
            <Box data-focus="file">
              <FileUpload
                testId="open-backup-file"
                buttonTitle={
                  phase.kind === 'choosing' || phase.kind === 'checking'
                    ? 'Choose a file'
                    : 'Choose another file'
                }
                noFileSelectedMessage="No backup chosen"
                fileTypes=".zip"
                enabled={phase.kind !== 'checking' && !work}
                onFileSelected={chooseFile}
              />
            </Box>
          </>
        )}
        <Box
          data-focus="status"
          tabIndex={-1}
          role="status"
          sx={{
            display: 'flex',
            flexDirection: 'column',
            gap: 1,
            outline: 'none',
          }}
        >
          {phase.kind === 'ready' && !work && (
            <Typography>{backupSummary(phase.backup)}</Typography>
          )}
          {failure && failure.field === undefined && (
            <Alert severity="error">{failure.message}</Alert>
          )}
          {phase.kind === 'done' &&
            phase.sameCourseIds.map(({ courseId, project }) => (
              <Alert key={`${project} ${courseId}`} severity="warning">
                {project} has the same course ID. A learning platform will treat
                both as one course. The only way to a new ID is to import the
                course package into a project that already has it.
              </Alert>
            ))}
          {phase.kind === 'done' && phase.notChecked.length > 0 && (
            <Alert severity="warning">
              Couldn&apos;t check {phase.notChecked.join(', ')} for the same
              course ID.
            </Alert>
          )}
          {phase.kind === 'unfinished' && !work && (
            <Alert severity="warning">
              {phase.message} {phase.created.name} in {phase.created.place}{' '}
              holds {phase.created.parts.join(', ')}. It can be opened once the
              restore is finished.
            </Alert>
          )}
          {statusText !== undefined && <Typography>{statusText}</Typography>}
        </Box>
        {phase.kind === 'ready' && (
          <>
            {phase.backup.unreadableCourses.length > 0 && (
              <Alert severity="warning">
                RapidCMI5 can&apos;t read{' '}
                {phase.backup.unreadableCourses.join(', ')}. The file is
                restored as it is.
              </Alert>
            )}
            {canChoosePlace ? (
              <FormControl
                data-focus="place"
                disabled={Boolean(work)}
                error={placeFailure !== undefined}
              >
                <FormLabel id={placeLabelId}>Where</FormLabel>
                <RadioGroup
                  aria-labelledby={placeLabelId}
                  aria-describedby={placeHelpId}
                  value={place}
                  onChange={(_event, value) =>
                    choosePlace(
                      value === 'browser' ? 'browser' : 'folder',
                      phase.backup,
                    )
                  }
                >
                  <FormControlLabel
                    value="folder"
                    control={<Radio />}
                    label="In a folder on this computer"
                  />
                  <FormControlLabel
                    value="browser"
                    control={<Radio />}
                    label="In this browser only"
                  />
                </RadioGroup>
                <FormHelperText
                  id={placeHelpId}
                  role={placeFailure === undefined ? undefined : 'alert'}
                >
                  {placeFailure ??
                    (place === 'browser' &&
                      'Clearing site data deletes it. Download a backup to keep a copy.')}
                </FormHelperText>
              </FormControl>
            ) : (
              <>
                <Typography>
                  {host.kind === 'desktop'
                    ? 'The new project is saved in your RapidCMI5 folder.'
                    : 'The new project is kept only in this browser. Clearing site data deletes it.'}
                </Typography>
                {placeFailure !== undefined && (
                  <Alert severity="error">{placeFailure}</Alert>
                )}
              </>
            )}
            {names.kind === 'loading' && (
              <Typography role="status">Checking the project names…</Typography>
            )}
            {names.kind === 'failed' && (
              <Alert
                severity="error"
                action={
                  <Button
                    color="inherit"
                    sx={{ whiteSpace: 'nowrap' }}
                    onClick={() => loadNamesFor(place, phase.backup)}
                  >
                    Try again
                  </Button>
                }
              >
                Can&apos;t check the project names in {placeNames[place]}. No
                project was created.
              </Alert>
            )}
            {names.kind === 'ready' && (
              <Box data-focus="name">
                <TextFieldMainUi
                  id="open-backup-name"
                  label="Project name"
                  defaultValue={name}
                  required
                  isFullWidth
                  isClearable={false}
                  disabled={Boolean(work)}
                  error={nameError !== undefined}
                  helperText={
                    // The folder stays in view beside an error, because it is
                    // what the name is compared by.
                    nameError && folderText ? (
                      <>
                        {nameError}
                        <br />
                        {folderText}
                      </>
                    ) : (
                      nameError || folderText
                    )
                  }
                  onChange={(value: string) => {
                    setName(value);
                    setIsNameTyped(true);
                    setFailure(undefined);
                  }}
                  onEnter={restore}
                />
              </Box>
            )}
            {!phase.backup.manifest.history && (
              <Box>
                <Typography>
                  This backup holds no Git history, so the new project
                  can&apos;t sync with its old remote.
                </Typography>
                <FormControlLabel
                  control={
                    <Checkbox
                      checked={firstCommit}
                      disabled={Boolean(work)}
                      onChange={(event) => setFirstCommit(event.target.checked)}
                    />
                  }
                  label="Create a first commit with these files"
                />
              </Box>
            )}
          </>
        )}
      </Box>
    </BackupDialogFrame>
  );
}
