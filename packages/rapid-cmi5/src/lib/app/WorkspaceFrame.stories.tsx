import '../../../../../assets/brand/fonts/fonts.css';
import { useState } from 'react';
import Box from '@mui/material/Box';
import type { ActionFailure } from './FailureNotice';
import {
  FixtureFrame,
  longName,
  projects,
  useFixtureHost,
} from './test/hostFixture';

const noop = () => undefined;

type FixtureOptions = Parameters<typeof useFixtureHost>[0];

function Story({
  options,
  ...frame
}: { options: FixtureOptions } & Omit<
  Parameters<typeof FixtureFrame>[0],
  'host'
>) {
  const host = useFixtureHost(options);
  return (
    <Box sx={{ height: '100vh' }}>
      <FixtureFrame host={host} {...frame} />
    </Box>
  );
}

const web = { desktop: false, developerTools: true };
const desktop = { desktop: true, developerTools: true };

const failedSave = {
  status: { kind: 'failed' },
  detail: 'lesson-1/slide-2.md: the disk is full.',
  actions: { onRetry: noop, onDownloadLatestEdits: noop },
} as const;

export default {
  title: 'Shell/Workspace frame',
  parameters: { layout: 'fullscreen' },
};

export const WebFolderProject = {
  render: () => <Story options={web} />,
};

export const WebBrowserProject = {
  render: () => <Story options={web} project={projects.browser} />,
};

export const Desktop = {
  render: () => (
    <Story
      options={desktop}
      project={projects.desktop}
      save={{
        status: { kind: 'saved', notCommitted: true },
        detail: 'Last saved at 10:42.',
        actions: { onSaveNow: noop, onShowInFolder: noop },
      }}
      backupAction={{ projectId: 'project-1', available: true, run: noop }}
    />
  ),
};

/** AI Tools stays, because it has a switch of its own. */
export const DeveloperToolsOff = {
  render: () => (
    <Story
      options={{ desktop: true, developerTools: false }}
      project={projects.desktop}
    />
  ),
};

function DeveloperToolsSwitch() {
  const [developerTools, setDeveloperTools] = useState(true);
  return (
    <Story
      options={{ desktop: true, developerTools }}
      project={projects.desktop}
      initialTool="source-control"
    >
      <button type="button" onClick={() => setDeveloperTools((on) => !on)}>
        Switch Developer tools {developerTools ? 'off' : 'on'}
      </button>
    </Story>
  );
}

export const DeveloperToolsSwitchedOff = {
  render: () => <DeveloperToolsSwitch />,
};

export const LongNameWithFailedSave = {
  render: () => (
    <Story
      options={web}
      project={{ ...projects.browser, name: longName }}
      save={failedSave}
    />
  ),
};

/** The host hides the header, as it does with nav_disabled in the address. */
export const NavDisabled = {
  render: () => (
    <Story
      options={{ ...web, headerVisible: false }}
      project={{ ...projects.browser, name: longName }}
      save={failedSave}
    />
  ),
};

export const Opening = {
  render: () => <Story options={web} openingStep="Reading the Git status…" />,
};

function FailedMove() {
  const [failure, setFailure] = useState<ActionFailure | undefined>({
    at: 'files',
    message: "Network foundations has changes that couldn't be saved yet.",
    onStay: () => setFailure(undefined),
    onDownloadLatestEdits: noop,
  });
  return <Story options={web} failure={failure} />;
}

export const MoveRefused = { render: () => <FailedMove /> };

export const ReadOnly = {
  render: () => (
    <Story
      options={web}
      project={projects.browser}
      save={{
        status: { kind: 'read-only' },
        actions: { onTakeOver: noop, onDownloadLatestEdits: noop },
      }}
    />
  ),
};

export const NoRemote = {
  render: () => <Story options={web} git={{ kind: 'no-remote' }} />,
};

export const GitStatusUnavailable = {
  render: () => <Story options={web} git={{ kind: 'unavailable' }} />,
};

export const ManyUnpushedCommitsAndAiWorking = {
  render: () => (
    <Story
      options={{ ...desktop, aiThinking: true }}
      project={projects.desktop}
      git={{ kind: 'connected', unpushed: 140 }}
    />
  ),
};
