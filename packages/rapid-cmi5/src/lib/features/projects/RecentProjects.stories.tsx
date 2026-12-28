import { useMemo, useState } from 'react';
import { Box, Typography } from '@mui/material';
import type { Meta, StoryObj } from '@storybook/react-webpack5';
import {
  ago,
  browserEntry,
  createFixtureHost,
  day,
  desktopEntry,
  FixtureOptions,
  folderEntry,
  hour,
} from './fixtureHost';
import { ProjectsEnvironment, RecentProjects } from './RecentProjects';

const browser = {
  kind: 'browser',
  canPickFolder: true,
  storageAvailable: true,
  sitesExpire: false,
} satisfies ProjectsEnvironment;

function networks() {
  return folderEntry('Network foundations', {
    lastOpened: ago(2 * hour),
    createdAt: ago(40 * day),
    remoteUrl: 'https://git.example.com/courses/network-foundations.git',
  });
}

function onboarding() {
  return browserEntry('Onboarding', {
    lastOpened: ago(day),
    createdAt: ago(9 * day),
    lastBackup: { at: ago(3 * day), how: 'requested' },
  });
}

interface DemoArgs extends FixtureOptions {
  environment?: ProjectsEnvironment;
  /** Passes the backup action in, as the app does once backups exist. */
  withBackup?: boolean;
  /** Runs the screen with what the app can do today. */
  asToday?: boolean;
}

/** Runs the screen on the fixture host and shows what the author asked for last. */
function Demo({
  environment = browser,
  withBackup = false,
  asToday = false,
  ...fixture
}: DemoArgs) {
  const [last, setLast] = useState('nothing yet');
  const [options] = useState(fixture);
  const host = useMemo(() => createFixtureHost(options), [options]);
  return (
    <Box sx={{ height: '100vh', width: '100%', overflow: 'hidden' }}>
      <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
        <RecentProjects
          host={host}
          environment={environment}
          onNewProject={() => setLast('New project')}
          onClone={() => setLast('Clone')}
          onOpenBackup={asToday ? undefined : () => setLast('Open backup')}
          onDownloadBackup={
            withBackup
              ? ({ name }) => setLast(`Download backup of ${name}`)
              : undefined
          }
          onOpened={({ name }) => setLast(`Opened ${name}`)}
          desktopAppUrl="https://github.com/ByLightSDC/rapidcmi5/releases"
          canLocate={!asToday || environment.kind === 'browser'}
          offerTutorial={!asToday || environment.kind === 'browser'}
          newProjectNeedsFolder={asToday}
          whileOpening={asToday ? 'refuse' : 'replace'}
        />
        <Typography
          component="div"
          variant="body2"
          data-testid="story-action"
          sx={{ px: 2, py: 0.5, borderTop: 1, borderColor: 'divider' }}
        >
          Story: {last}
        </Typography>
      </Box>
    </Box>
  );
}

const meta: Meta<typeof Demo> = {
  title: 'Projects/Recent projects',
  component: Demo,
  parameters: { layout: 'fullscreen' },
};
export default meta;

type Story = StoryObj<typeof Demo>;

export const Returning: Story = {
  args: {
    recent: [
      networks(),
      folderEntry('Incident response', {
        lastOpened: ago(5 * day),
        createdAt: ago(60 * day),
        pinned: true,
      }),
    ],
    browser: [onboarding()],
  },
};

export const FirstVisit: Story = { args: {} };

export const FirstVisitDesktop: Story = {
  args: { environment: { kind: 'desktop' } },
};

export const Loading: Story = {
  args: { listProblems: { recent: 'hangs' } },
};

export const ListFailed: Story = {
  args: { listProblems: { recent: 'fails', browser: 'fails' } },
};

export const ListFailedDesktop: Story = {
  args: {
    environment: { kind: 'desktop' },
    // The shortcut stays out of the list, because its folder was not looked for.
    recent: [desktopEntry('Moved away', { access: 'not-found' })],
    listProblems: { desktop: 'fails' },
  },
};

export const AccessReasons: Story = {
  args: {
    recent: [
      folderEntry('Needs permission', {
        access: 'needs-permission',
        lastOpened: ago(hour),
      }),
      folderEntry('Denied', { access: 'denied', lastOpened: ago(2 * hour) }),
      folderEntry('Unavailable', {
        access: 'unavailable',
        accessDetail: 'another program is using it',
        lastOpened: ago(3 * hour),
      }),
      folderEntry('Stalled', { access: 'stalled', lastOpened: ago(4 * hour) }),
      folderEntry('Not found', {
        access: 'not-found',
        lastOpened: ago(12 * day),
      }),
      folderEntry('Open elsewhere', {
        access: 'open-elsewhere',
        lastOpened: ago(6 * hour),
      }),
    ],
    browser: [
      browserEntry('Unreadable', {
        access: 'unreadable',
        accessDetail: 'its files are damaged',
      }),
      browserEntry('Unfinished', {
        access: 'incomplete',
        created: {
          name: 'Unfinished',
          destination: { kind: 'browser' },
          parts: ['12 of 40 files'],
        },
      }),
    ],
    onOpen: {
      'Needs permission': {
        kind: 'ask',
        prompt: { kind: 'permission', folderName: 'Needs permission' },
      },
      'Open elsewhere': {
        kind: 'ask',
        prompt: {
          kind: 'open-elsewhere',
          holder: { host: 'classroom-pc', lastSeen: ago(3 * 60_000) },
        },
      },
      Denied: { kind: 'failed', error: { reason: 'denied' } },
      'Not found': {
        kind: 'ask',
        prompt: {
          kind: 'confirm-project',
          found: 'the project Network basics',
          courses: ['Cables and switches', 'Routing'],
        },
      },
      Unreadable: {
        kind: 'failed',
        error: { reason: 'unreadable', detail: 'its files are damaged' },
      },
    },
  },
};

/** What the author sees before the host can remove projects or make backups. */
export const ActionsNotPassedIn: Story = {
  args: {
    recent: [networks()],
    browser: [
      onboarding(),
      browserEntry('Unfinished', { access: 'incomplete' }),
    ],
    withoutRemoveClosed: true,
  },
};

export const OpenFails: Story = {
  args: {
    delay: 300,
    recent: [networks(), folderEntry('Incident response')],
    browser: [onboarding()],
    onOpen: {
      'Network foundations': {
        kind: 'failed',
        error: {
          reason: 'unavailable',
          detail: 'another program is using it',
        },
      },
      'Incident response': {
        kind: 'failed',
        error: { reason: 'other', detail: 'RC5.yaml has an error in line 4' },
      },
      Onboarding: { kind: 'kept-current', projectName: 'Network foundations' },
    },
  },
};

export const LocateFails: Story = {
  args: {
    environment: { kind: 'desktop' },
    recent: [
      desktopEntry('Moved away', {
        access: 'not-found',
        lastOpened: ago(30 * day),
      }),
    ],
    onOpen: {
      'Moved away': {
        kind: 'failed',
        error: {
          reason: 'other',
          detail: 'choose a project folder inside your RapidCMI5 folder',
        },
      },
    },
  },
};

export const OpenFolderFails: Story = {
  args: {
    recent: [networks()],
    onOpen: {
      'pick-folder': {
        kind: 'failed',
        error: {
          reason: 'denied',
          detail: 'permission was denied',
          folderName: 'Old courses',
        },
      },
    },
  },
};

export const Opening: Story = {
  args: {
    recent: [networks(), folderEntry('Incident response')],
    onOpen: { 'Network foundations': { kind: 'hang' } },
  },
};

export const SupersededOpenHadWritten: Story = {
  args: {
    delay: 1500,
    recent: [networks(), folderEntry('Incident response')],
    onOpen: {
      'Network foundations': {
        kind: 'superseded',
        created: {
          name: 'Network foundations',
          destination: { kind: 'folder', folderName: 'Network foundations' },
          parts: ['a copy of its Git history in .rapid-git'],
        },
      },
      'Incident response': { kind: 'hang' },
    },
  },
};

export const CompatibilityBrowser: Story = {
  args: {
    recent: [networks()],
    onOpen: {
      'Network foundations': {
        kind: 'ask',
        prompt: { kind: 'compatibility', environment: 'browser' },
      },
    },
  },
};

export const CompatibilityDesktop: Story = {
  args: {
    environment: { kind: 'desktop' },
    desktop: [desktopEntry('Network foundations')],
    onOpen: {
      'Network foundations': {
        kind: 'ask',
        prompt: { kind: 'compatibility', environment: 'desktop' },
      },
    },
  },
};

export const SameName: Story = {
  args: {
    recent: [
      folderEntry('Security basics', {
        id: 'team-a',
        lastOpened: ago(hour),
        createdAt: ago(20 * day),
        addedAt: ago(12 * day),
        remoteUrl: 'https://git.example.com/team-a/security-basics.git',
      }),
      folderEntry('Security basics', {
        id: 'team-b',
        lastOpened: ago(2 * hour),
        createdAt: ago(90 * day),
        addedAt: ago(80 * day),
        remoteUrl: 'https://git.example.com/team-b/security-basics.git',
      }),
    ],
    browser: [browserEntry('Security basics', { createdAt: ago(4 * day) })],
  },
};

export const BrowserProjects: Story = {
  args: {
    withBackup: true,
    browser: [
      onboarding(),
      browserEntry('Safety at work', {
        lastOpened: ago(3 * hour),
        lastBackup: { at: ago(2 * day), how: 'pushed' },
      }),
      browserEntry('First ideas', { lastOpened: ago(4 * day) }),
    ],
    health: { persisted: true, level: 'ok' },
  },
};

export const BrowserStorageAlmostFull: Story = {
  args: {
    withBackup: true,
    browser: [onboarding(), browserEntry('First ideas')],
    health: { persisted: false, level: 'warn' },
  },
};

export const RemovalRefused: Story = {
  args: {
    browser: [
      browserEntry('Damaged', {
        access: 'unreadable',
        accessDetail: 'its files are damaged',
      }),
    ],
    onRemove: {
      Damaged: {
        reason: 'open-elsewhere',
        detail: 'close RapidCMI5 in the other tab first',
      },
    },
  },
};

export const BrowserProjectsReadOnly: Story = {
  args: {
    withBackup: true,
    browser: [
      browserEntry('Onboarding', { access: 'open-elsewhere' }),
      browserEntry('Safety at work', { access: 'open-elsewhere' }),
    ],
  },
};

export const Desktop: Story = {
  args: {
    environment: { kind: 'desktop' },
    desktop: [
      desktopEntry('Network foundations', { createdAt: ago(40 * day) }),
      desktopEntry('Never opened', { createdAt: ago(3 * day) }),
      desktopEntry('Broken folder', {
        access: 'unreadable',
        accessDetail: 'the folder cannot be read',
      }),
    ],
    recent: [
      desktopEntry('Network foundations', { lastOpened: ago(2 * hour) }),
      desktopEntry('Moved away', {
        access: 'not-found',
        lastOpened: ago(30 * day),
      }),
    ],
  },
};

export const NoFolderPicker: Story = {
  args: {
    environment: { ...browser, canPickFolder: false, sitesExpire: true },
    browser: [onboarding()],
  },
};

export const BrowserStorageUnavailable: Story = {
  args: {
    environment: { ...browser, storageAvailable: false },
    recent: [networks()],
    listProblems: { browser: 'fails' },
  },
};

export const NoStorageAndNoPicker: Story = {
  args: {
    environment: { ...browser, storageAvailable: false, canPickFolder: false },
    listProblems: { browser: 'fails' },
  },
};

export const TutorialBeingCreated: Story = {
  args: {
    recent: [networks()],
    onOpen: { tutorial: { kind: 'hang' } },
  },
};

export const TutorialFails: Story = {
  args: {
    onOpen: {
      tutorial: {
        kind: 'failed',
        error: { reason: 'other', detail: 'the browser storage is full' },
      },
    },
  },
};

export const TutorialOpened: Story = {
  args: {
    recent: [networks()],
    browser: [
      browserEntry('RapidCMI5 tutorial', {
        tutorial: true,
        lastOpened: ago(hour),
      }),
    ],
  },
};

export const LongNames: Story = {
  args: {
    recent: [
      folderEntry(
        'Advanced operational security awareness for distributed engineering teams, second edition',
        {
          lastOpened: ago(hour),
          createdAt: ago(20 * day),
          remoteUrl:
            'https://git.example.com/learning-and-development/advanced-operational-security-awareness-second-edition.git',
        },
      ),
    ],
  },
};

/** Open the first project, then the second one, to see it refused. */
export const TodayInBrowser: Story = {
  args: {
    asToday: true,
    recent: [networks(), folderEntry('Incident response')],
    onOpen: { 'Network foundations': { kind: 'hang' } },
  },
};

export const TodayWithoutFolderPicker: Story = {
  args: {
    asToday: true,
    environment: { ...browser, canPickFolder: false },
  },
};

export const TodayOnDesktop: Story = {
  args: {
    asToday: true,
    environment: { kind: 'desktop' },
    recent: [desktopEntry('Network foundations'), desktopEntry('Moved away')],
    onOpen: {
      'Moved away': { kind: 'failed', error: { reason: 'not-found' } },
    },
  },
};
