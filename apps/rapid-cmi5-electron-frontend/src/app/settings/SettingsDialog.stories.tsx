import { useState } from 'react';
import { configureStore } from '@reduxjs/toolkit';
import { Provider } from 'react-redux';
import { MemoryRouter } from 'react-router';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import type { StoryContext } from '@storybook/react-webpack5';
import {
  AppNotificationsProvider,
  commonAppReducer,
  initialCommonAppState,
  themePreference as selectThemePreference,
  type ProductPreference,
} from '@rapid-cmi5/ui';
import { ShellThemeProvider } from '../styles/ShellThemeProvider';
import { SettingsDialog, type SettingsDialogProps } from './SettingsDialog';
import { projects } from './test/projects';

const preferences: ProductPreference[] = ['system', 'light', 'dark'];

type StoryProps = Partial<Omit<SettingsDialogProps, 'open' | 'onClose'>>;

function Story(props: StoryProps) {
  const [open, setOpen] = useState(true);
  return (
    <Box sx={{ padding: 'var(--rc-page-pad)' }}>
      <Button variant="outlined" onClick={() => setOpen(true)}>
        Settings
      </Button>
      <SettingsDialog
        initialSection="appearance"
        isDesktop={false}
        project={null}
        backupAction={null}
        {...props}
        open={open}
        onClose={() => setOpen(false)}
      />
    </Box>
  );
}

/** The real theme provider of the app, which starts with the mode of the toolbar. */
const withShellTheme = (props: StoryProps) => ({
  render: (_args: unknown, { globals }: StoryContext) => {
    const themePreference = preferences.find(
      (preference) => preference === globals['productMode'],
    );
    const store = configureStore({
      reducer: { commonApp: commonAppReducer },
      preloadedState: {
        commonApp: { ...initialCommonAppState, themePreference },
      },
    });
    return (
      <Provider store={store} key={themePreference}>
        <ShellThemeProvider
          readStored={async () => selectThemePreference(store.getState())}
        >
          <AppNotificationsProvider>
            <MemoryRouter>
              <Story {...props} />
            </MemoryRouter>
          </AppNotificationsProvider>
        </ShellThemeProvider>
      </Provider>
    );
  },
});

export default {
  title: 'Settings/Settings dialog',
  parameters: { layout: 'fullscreen' },
};

export const Appearance = withShellTheme({});

export const SavingWithoutProject = withShellTheme({
  initialSection: 'editing-saving',
});

export const SavingInBrowser = withShellTheme({
  initialSection: 'editing-saving',
  project: projects.browser,
  lastCopy: 'Backup requested 3 days ago',
});

export const SavingInFolder = withShellTheme({
  initialSection: 'editing-saving',
  project: projects.folder,
});

export const SavingOnDesktop = withShellTheme({
  initialSection: 'editing-saving',
  isDesktop: true,
  project: projects.desktop,
});

export const SavingAutomaticWithBackup = withShellTheme({
  initialSection: 'editing-saving',
  project: { ...projects.browser, saving: 'automatic' },
  lastCopy: 'Backup requested 3 days ago',
  backupAction: {
    projectId: 'project-1',
    available: true,
    run: () => undefined,
  },
});

export const MoreOnWeb = withShellTheme({ initialSection: 'more' });

export const MoreOnDesktop = withShellTheme({
  initialSection: 'more',
  isDesktop: true,
});

export const AboutOnWeb = withShellTheme({ initialSection: 'about' });

export const AboutOnDesktop = withShellTheme({
  initialSection: 'about',
  isDesktop: true,
});
