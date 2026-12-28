import { ComponentProps, useRef, useState } from 'react';
import type { Meta, StoryObj } from '@storybook/react-webpack5';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import {
  CloneDialog,
  ClonedProject,
  CloneOutcome,
  CloneProgress,
} from './CloneDialog';
import { CloneRequest } from './cloneForm';

type DialogProps = ComponentProps<typeof CloneDialog>;

/** How the pretended host of a story answers. */
interface HostStory {
  host?: DialogProps['host'];
  gitAccount?: DialogProps['gitAccount'];
  /** Whether git.example.com has a saved account. */
  hasSavedSignIn?: boolean;
  requireCommitAuthor?: boolean;
  /** The answers to Clone in turn. After the last one a clone never ends. */
  outcomes?: CloneOutcome[];
  retryOutcome?: CloneOutcome;
  /** What the author sees while the clone runs. */
  progress?: CloneProgress;
  /** The answer to Cancel while the clone runs. */
  stopOutcome?: CloneOutcome;
  /** Leaves out every optional part of the dialog outside of the host. */
  withoutExtras?: boolean;
}

const web: DialogProps['host'] = {
  kind: 'web',
  canPickFolder: true,
  browserSentence:
    'Kept only in this browser. Clearing site data deletes it. Download a backup to keep a copy.',
};

/** Not an argument of the story, so the controls of Storybook do not show it. */
const savedSignIns = [
  { origin: 'https://git.example.com', user: 'ann', password: 'zz-saved' },
];

const complete: ClonedProject = {
  name: 'networks',
  place: 'Documents/networks',
  missing: 'settings',
};

const incomplete: ClonedProject = {
  ...complete,
  missing: 'files',
  received: { done: 120, total: 480 },
};

/**
 * Picks what a story shows of a request. The sign-in is left out, so nobody can
 * read an access token from the page or from a screenshot.
 */
function requestSummary(request: CloneRequest) {
  const { url, name, place, usePickedFolder, branch, shallow } = request;
  return {
    url,
    name,
    place,
    usePickedFolder,
    branch: branch ?? 'the default branch',
    shallow,
    hasSignIn: Boolean(request.signIn),
    hasAuthor: Boolean(request.author),
  };
}

/** Opens the dialog from a button, so a story also shows where the focus returns. */
function CloneStory({
  host = web,
  gitAccount,
  hasSavedSignIn = false,
  requireCommitAuthor,
  outcomes = [],
  retryOutcome = { kind: 'done' },
  progress,
  stopOutcome = { kind: 'cancelled' },
  withoutExtras = false,
}: HostStory) {
  const [open, setOpen] = useState(true);
  const [request, setRequest] = useState('');
  const callsRef = useRef(0);
  const stopRef = useRef<() => void>(() => undefined);

  return (
    <Box
      sx={{ p: 3, minHeight: '100vh', bgcolor: 'background.default' }}
      component="main"
    >
      <Button
        variant="contained"
        onClick={() => {
          // Each opening gets the same answers from the start.
          callsRef.current = 0;
          setOpen(true);
        }}
      >
        Clone
      </Button>
      <Box
        component="pre"
        data-testid="request"
        sx={{ whiteSpace: 'pre-wrap' }}
      >
        {request}
      </Box>
      <CloneDialog
        open={open}
        host={host}
        takenNames={['my-course']}
        gitAccount={gitAccount}
        savedSignIns={hasSavedSignIn ? savedSignIns : undefined}
        requireCommitAuthor={requireCommitAuthor}
        onClone={(next, onProgress) => {
          setRequest(JSON.stringify(requestSummary(next), null, 2));
          if (progress) onProgress(progress);
          const outcome = outcomes[callsRef.current];
          callsRef.current += 1;
          return new Promise((resolve) => {
            stopRef.current = () => resolve(stopOutcome);
            if (outcome) resolve(outcome);
          });
        }}
        onRetry={async () => retryOutcome}
        onStop={withoutExtras ? undefined : () => stopRef.current()}
        onOpenGitAccount={withoutExtras ? undefined : () => undefined}
        offerRememberSignIn={!withoutExtras}
        onClose={() => setOpen(false)}
      />
    </Box>
  );
}

const meta: Meta<typeof CloneStory> = {
  title: 'Projects/Clone',
  component: CloneStory,
};
export default meta;

type Story = StoryObj<typeof CloneStory>;

const done: CloneOutcome[] = [{ kind: 'done' }];

export const Web: Story = { args: { outcomes: done } };

export const Desktop: Story = {
  args: { host: { kind: 'desktop' }, outcomes: done },
};

export const NoFolderPicker: Story = {
  args: { host: { ...web, canPickFolder: false }, outcomes: done },
};

export const WithGitAccount: Story = {
  args: {
    gitAccount: { name: 'Ann Author', email: 'ann@example.com' },
    outcomes: done,
  },
};

/** The commit author is needed until the first commit asks for it. */
export const AuthorRequired: Story = {
  args: { requireCommitAuthor: true, outcomes: done },
};

/** What an app shows that keeps projects only in folders and has no extras. */
export const WithoutExtras: Story = {
  args: {
    host: { kind: 'web', canPickFolder: true },
    withoutExtras: true,
    requireCommitAuthor: true,
    outcomes: done,
  },
};

/** Type a URL of git.example.com to see the saved account. */
export const SavedSignIn: Story = {
  args: {
    hasSavedSignIn: true,
    outcomes: done,
  },
};

export const Connecting: Story = {
  args: { progress: { step: 'connecting' } },
};

export const ReceivingWithTotal: Story = {
  args: { progress: { step: 'receiving', done: 120, total: 480 } },
};

export const ReceivingWithoutTotal: Story = {
  args: { progress: { step: 'receiving', done: 120 } },
};

export const Opening: Story = { args: { progress: { step: 'opening' } } };

export const PickerDismissed: Story = {
  args: { outcomes: [{ kind: 'cancelled' }, ...done] },
};

/** The first try is asked to sign in, the second one is refused, the third one works. */
export const SignInAsked: Story = {
  args: {
    outcomes: [
      { kind: 'sign-in', pickedFolder: 'Documents' },
      { kind: 'sign-in', pickedFolder: 'Documents' },
      ...done,
    ],
  },
};

export const NotFound: Story = {
  args: {
    outcomes: [
      { kind: 'failed', reason: 'not-found', pickedFolder: 'Documents' },
      ...done,
    ],
  },
};

export const UnreachableInBrowser: Story = {
  args: { outcomes: [{ kind: 'failed', reason: 'unreachable' }, ...done] },
};

export const UnreachableOnDesktop: Story = {
  args: {
    host: { kind: 'desktop' },
    outcomes: [{ kind: 'failed', reason: 'unreachable' }, ...done],
  },
};

export const FolderExists: Story = {
  args: {
    outcomes: [
      {
        kind: 'failed',
        reason: 'other',
        field: 'name',
        message: 'Documents already has a folder with this name.',
        pickedFolder: 'Documents',
      },
      ...done,
    ],
  },
};

export const StorageFull: Story = {
  args: {
    outcomes: [
      {
        kind: 'failed',
        reason: 'other',
        message: 'This browser has no room left for the project.',
        leftAt: 'this browser',
      },
    ],
  },
};

/** Press Cancel while the clone runs. */
export const Stopped: Story = {
  args: {
    progress: { step: 'receiving', done: 120, total: 480 },
    stopOutcome: { kind: 'cancelled', created: incomplete },
  },
};

export const SettingsNotWritten: Story = {
  args: {
    outcomes: [
      {
        kind: 'failed',
        reason: 'other',
        message: 'The disk is full.',
        created: complete,
      },
    ],
    retryOutcome: {
      kind: 'failed',
      reason: 'other',
      message: 'The disk is still full.',
      created: complete,
    },
  },
};

export const ShortcutNotRecorded: Story = {
  args: {
    outcomes: [
      {
        kind: 'failed',
        reason: 'other',
        message: 'The browser refused to store it.',
        created: { ...complete, missing: 'shortcut' },
      },
    ],
  },
};

export const NotOpened: Story = {
  args: {
    outcomes: [
      {
        kind: 'failed',
        reason: 'other',
        message: 'The folder did not answer in time.',
        created: { ...complete, missing: 'opening' },
      },
    ],
  },
};
