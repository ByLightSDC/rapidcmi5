import { ComponentProps, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-webpack5';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Dialog from '@mui/material/Dialog';
import DialogActions from '@mui/material/DialogActions';
import DialogTitle from '@mui/material/DialogTitle';
import {
  CreatedProject,
  dialogSx,
  NewProjectDialog,
  NewProjectOutcome,
  NewProjectStep,
  PackageResult,
} from './NewProjectDialog';
import { NewProjectRequest, RemoteUrlCheck } from './newProjectForm';

type DialogProps = ComponentProps<typeof NewProjectDialog>;

/** How the pretended host of a story answers. */
interface HostStory {
  host?: DialogProps['host'];
  takenNames?: string[];
  gitAccount?: DialogProps['gitAccount'];
  /** The answer to Create, or nothing for a create that never ends. */
  outcome?: NewProjectOutcome;
  retryOutcome?: NewProjectOutcome;
  step?: NewProjectStep;
  /** The result of every package check, or nothing for one that never ends. */
  packageResult?: (file: File) => PackageResult;
  requireCommitAuthor?: boolean;
  /** Leaves out every optional part of the dialog outside of the host. */
  withoutExtras?: boolean;
}

const web: DialogProps['host'] = {
  kind: 'web',
  canPickFolder: true,
  browserSentence:
    'Kept only in this browser. Clearing site data deletes it. Download a backup to keep a copy.',
};

const created: CreatedProject = {
  name: 'network-essentials',
  place: 'Documents/network-essentials',
  missing: 'course',
  canOpen: true,
};

/** Stands in for the check of a remote URL, which the app adds later. */
function checkRemoteUrl(text: string): RemoteUrlCheck {
  try {
    const url = new URL(text);
    if (url.protocol !== 'https:') {
      return { problem: 'Must start with https://' };
    }
    return url.username || url.password
      ? { problem: 'Enter the user name in its own field.' }
      : { origin: url.origin };
  } catch {
    // An address that cannot be read has no server to send anything to.
    return { problem: 'This is not a valid URL.' };
  }
}

/**
 * Picks what a story shows of a request. The sign-in is left out, so nobody can
 * read an access token from the page or from a screenshot.
 */
function requestSummary(request: NewProjectRequest) {
  const { name, place, start, courseName, description, branch } = request;
  return {
    name,
    place,
    start:
      start.kind === 'package' ? { ...start, file: start.file.name } : start,
    courseName,
    description,
    branch,
    hasAuthor: Boolean(request.author),
    hasRemote: Boolean(request.remote),
  };
}

/** Opens the dialog from a button, so a story also shows where the focus returns. */
function NewProjectStory({
  host = web,
  takenNames = ['my-course', 'Kurs A'],
  gitAccount,
  outcome,
  retryOutcome = { kind: 'done' },
  step,
  packageResult,
  requireCommitAuthor,
  withoutExtras = false,
}: HostStory) {
  const [open, setOpen] = useState(true);
  const [result, setResult] = useState<PackageResult>();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [request, setRequest] = useState('');
  const stopRef = useRef<() => void>(() => undefined);

  return (
    <Box
      sx={{ p: 3, minHeight: '100vh', bgcolor: 'background.default' }}
      component="main"
    >
      <Button variant="contained" onClick={() => setOpen(true)}>
        New project
      </Button>
      <Box
        component="pre"
        data-testid="request"
        sx={{ whiteSpace: 'pre-wrap' }}
      >
        {request}
      </Box>
      <NewProjectDialog
        open={open}
        host={host}
        checks={{
          takenNames,
          checkRemoteUrl,
          branchProblem: (branch) =>
            /\s/.test(branch)
              ? 'Git does not accept this branch name.'
              : undefined,
        }}
        suggestedCourseId="https://course/0b7f3c1e"
        gitAccount={gitAccount}
        packageResult={result}
        onChoosePackage={
          withoutExtras ? undefined : (file) => setResult(packageResult?.(file))
        }
        onCreate={(next, onStep) => {
          setRequest(JSON.stringify(requestSummary(next), null, 2));
          if (step) onStep(step);
          return new Promise((resolve) => {
            stopRef.current = () => resolve({ kind: 'cancelled' });
            if (outcome) resolve(outcome);
          });
        }}
        onRetry={async () => retryOutcome}
        onOpenAsItIs={async () => ({ kind: 'done' })}
        onStop={withoutExtras ? undefined : () => stopRef.current()}
        onOpenGitAccount={
          withoutExtras ? undefined : () => setSettingsOpen(true)
        }
        offerRememberSignIn={!withoutExtras}
        requireCommitAuthor={requireCommitAuthor}
        onClose={() => setOpen(false)}
      />
      {/* Stands in for the settings, which open over the dialog and leave it mounted. */}
      <Dialog
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        aria-labelledby="git-account-title"
        sx={dialogSx}
      >
        <DialogTitle id="git-account-title">Git account</DialogTitle>
        <DialogActions>
          <Button autoFocus onClick={() => setSettingsOpen(false)}>
            Back to the project
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
}

const meta: Meta<typeof NewProjectStory> = {
  title: 'Projects/New project',
  component: NewProjectStory,
};
export default meta;

type Story = StoryObj<typeof NewProjectStory>;

export const Web: Story = { args: { outcome: { kind: 'done' } } };

export const Desktop: Story = {
  args: { host: { kind: 'desktop' }, outcome: { kind: 'done' } },
};

export const NoFolderPicker: Story = {
  args: { host: { ...web, canPickFolder: false }, outcome: { kind: 'done' } },
};

export const WithGitAccount: Story = {
  args: {
    gitAccount: { name: 'Ann Author', email: 'ann@example.com' },
    outcome: { kind: 'done' },
  },
};

/** Fill in some fields, open the Git account settings and come back. */
export const GitAccountDetour: Story = {
  args: { outcome: { kind: 'done' } },
};

export const Creating: Story = { args: { step: 'course' } };

export const PickerDismissed: Story = {
  args: { outcome: { kind: 'cancelled' } },
};

export const FolderExists: Story = {
  args: {
    outcome: {
      kind: 'failed',
      field: 'name',
      message: 'Documents already has a folder with this name.',
    },
  },
};

export const PermissionDenied: Story = {
  args: {
    outcome: {
      kind: 'failed',
      field: 'place',
      message:
        'The browser was not allowed to write to Documents. Nothing was created.',
    },
  },
};

export const StorageFull: Story = {
  args: {
    outcome: {
      kind: 'failed',
      message: 'This browser has no room left for the project.',
      leftAt: 'this browser',
    },
  },
};

export const CourseNotWritten: Story = {
  args: {
    outcome: { kind: 'failed', message: 'The disk is full.', created },
    retryOutcome: {
      kind: 'failed',
      message: 'The disk is still full.',
      created,
    },
  },
};

export const NotStaged: Story = {
  args: {
    outcome: {
      kind: 'failed',
      message: 'Git could not write its index.',
      created: { ...created, missing: 'staging' },
    },
  },
};

export const NotOpened: Story = {
  args: {
    outcome: {
      kind: 'failed',
      message: 'The folder did not answer in time.',
      created: { ...created, missing: 'opening' },
    },
  },
};

export const Stopped: Story = {
  args: { outcome: { kind: 'cancelled', created } },
};

export const PackageBeingChecked: Story = { args: {} };

export const PackageAccepted: Story = {
  args: {
    outcome: { kind: 'done' },
    packageResult: (file) => ({
      file,
      kind: 'ready',
      archivedCourseId: 'https://course/archived-7',
    }),
  },
};

export const PackageRefused: Story = {
  args: {
    packageResult: (file) => ({
      file,
      kind: 'refused',
      message: 'This ZIP has no RC5.yaml.',
    }),
  },
};

export const PackageMalformed: Story = {
  args: {
    packageResult: (file) => ({
      file,
      kind: 'refused',
      message: 'RC5.yaml can’t be read.',
    }),
  },
};

export const PackageIdUsed: Story = {
  args: {
    outcome: { kind: 'done' },
    packageResult: (file) => ({
      file,
      kind: 'ready',
      archivedCourseId: 'https://course/archived-7',
      existingCourse: 'Network essentials',
    }),
  },
};

/** What an app shows that keeps projects only in folders and has no extras. */
export const WithoutExtras: Story = {
  args: {
    host: { kind: 'web', canPickFolder: true },
    withoutExtras: true,
    requireCommitAuthor: true,
    outcome: { kind: 'done' },
  },
};
