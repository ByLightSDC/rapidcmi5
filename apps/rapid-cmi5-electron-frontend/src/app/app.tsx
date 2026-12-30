import { BrowserRouter as RouterWrapper } from 'react-router';

/* Branded */
import {
  aiPanelLayout,
  AppNotificationsProvider,
  scrollbarStyles,
  SizingContextProvider,
  TimePickerProvider,
} from '@rapid-cmi5/ui';

/* Material */
import CssBaseline from '@mui/material/CssBaseline';
import GlobalStyles from '@mui/material/GlobalStyles';
import Paper from '@mui/material/Paper';
import Box from '@mui/material/Box';
import { Panel, PanelGroup } from 'react-resizable-panels';

import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';

import { storedThemePreference } from './redux/store';
import { ShellThemeProvider } from './styles/ShellThemeProvider';
import UserConfig from './contexts/UserConfigContext';
import Auth from './contexts/AuthContext';
import { RapidCmi5Wrapper } from './RapidCmi5Wrapper';
import CodingAgentsPanel from './components/terminal/CodingAgentsPanel';
import { KeptPanel } from './components/terminal/KeptPanel';
import TerminalPanel from './components/terminal/TerminalPanel';
import { useWaitingEditNotice } from './components/terminal/useWaitingEditNotice';
import { AppUiProvider, useAppUi } from './contexts/AppUiContext';

const mainId = 'app-routes';

export default function App() {
  return (
    <ShellThemeProvider readStored={storedThemePreference}>
      <CssBaseline enableColorScheme>
        <GlobalStyles styles={scrollbarStyles} />
        <LocalizationProvider dateAdapter={AdapterDateFns}>
          <AppNotificationsProvider>
            <RouterWrapper>
              <Paper
                elevation={0}
                style={{
                  width: '100%',
                  height: '100vh',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                }}
              >
                <SizingContextProvider>
                  <TimePickerProvider>
                    <UserConfig>
                      <Auth>
                        <AppUiProvider>
                          <AppWorkspace />
                        </AppUiProvider>
                      </Auth>
                    </UserConfig>
                  </TimePickerProvider>
                </SizingContextProvider>
              </Paper>
            </RouterWrapper>
          </AppNotificationsProvider>
        </LocalizationProvider>
      </CssBaseline>
    </ShellThemeProvider>
  );
}

function AppWorkspace() {
  const {
    isElectron,
    aiOpen,
    terminalOpen,
    suggestedEdit,
    waitingEdit,
    closeAiPanel,
    setTerminalOpen,
    setAiThinking,
  } = useAppUi();
  useWaitingEditNotice(aiOpen ? undefined : waitingEdit?.id);

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        width: '100%',
        height: '100%',
        minHeight: 0,
      }}
    >
      <a
        href={`#${mainId}`}
        className="skip-link"
        onClick={(event) => {
          // The app has its own addresses, so the link moves focus without changing the address.
          event.preventDefault();
          // The header stands inside the main part, so a screen marks what follows its header.
          const target =
            document.querySelector<HTMLElement>('[data-skip-target]') ??
            document.getElementById(mainId);
          target?.focus();
        }}
      >
        Skip to main content
      </a>

      <main
        id={mainId}
        tabIndex={-1}
        style={{
          display: 'flex',
          flex: '1 1 auto',
          width: '100%',
          overflow: 'hidden',
        }}
      >
        <PanelGroup
          direction="vertical"
          style={{
            width: '100%',
            height: '100%',
            minHeight: 0,
          }}
        >
          <Panel style={{ overflow: 'hidden' }}>
            <PanelGroup
              direction="horizontal"
              style={{
                position: 'relative',
                width: '100%',
                height: '100%',
                minWidth: 0,
              }}
            >
              <Panel style={{ overflow: 'hidden' }}>
                <Box
                  sx={{
                    minWidth: 0,
                    height: '100%',
                    overflow: 'hidden',
                  }}
                >
                  <RapidCmi5Wrapper />
                </Box>
              </Panel>
              {isElectron && (
                <KeptPanel
                  open={aiOpen}
                  direction="horizontal"
                  defaultSize={Math.min(
                    aiPanelLayout.defaultShare,
                    (aiPanelLayout.width / window.innerWidth) * 100,
                  )}
                  minSize={aiPanelLayout.minShare}
                  maxSize={aiPanelLayout.maxShare}
                >
                  <CodingAgentsPanel
                    open={aiOpen}
                    onClose={closeAiPanel}
                    onThinkingChange={setAiThinking}
                    suggestedEdit={suggestedEdit}
                  />
                </KeptPanel>
              )}
            </PanelGroup>
          </Panel>
          {isElectron && (
            <KeptPanel
              open={terminalOpen}
              direction="vertical"
              defaultSize={28}
              minSize={16}
              maxSize={60}
            >
              <TerminalPanel
                open={terminalOpen}
                onOpenChange={setTerminalOpen}
                showFloatingButton={false}
              />
            </KeptPanel>
          )}
        </PanelGroup>
      </main>
    </Box>
  );
}
