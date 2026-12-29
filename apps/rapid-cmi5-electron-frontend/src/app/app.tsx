import { BrowserRouter as RouterWrapper } from 'react-router';

/* Branded */
import {
  AppNotificationsProvider,
  SizingContextProvider,
  TimePickerProvider,
} from '@rapid-cmi5/ui';

/* Material */
import CssBaseline from '@mui/material/CssBaseline';
import Paper from '@mui/material/Paper';
import Box from '@mui/material/Box';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';

import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';

import { storedThemePreference } from './redux/store';
import { ShellThemeProvider } from './styles/ShellThemeProvider';
import UserConfig from './contexts/UserConfigContext';
import Auth from './contexts/AuthContext';
import { RapidCmi5Wrapper } from './RapidCmi5Wrapper';
import CodingAgentsPanel from './components/terminal/CodingAgentsPanel';
import TerminalPanel from './components/terminal/TerminalPanel';
import { AppUiProvider, useAppUi } from './contexts/AppUiContext';

const mainId = 'app-routes';

export default function App() {
  return (
    <ShellThemeProvider readStored={storedThemePreference}>
      <CssBaseline enableColorScheme>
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
    closeAiPanel,
    setTerminalOpen,
    setAiThinking,
  } = useAppUi();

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
              {isElectron && aiOpen && (
                <>
                  <PanelResizeHandle
                    style={{
                      width: 1,
                      backgroundColor: 'grey',
                      opacity: 0.4,
                      cursor: 'col-resize',
                    }}
                  />
                  <Panel
                    defaultSize={30}
                    minSize={18}
                    maxSize={55}
                    style={{ overflow: 'hidden' }}
                  >
                    <CodingAgentsPanel
                      open={aiOpen}
                      onClose={closeAiPanel}
                      onThinkingChange={setAiThinking}
                      suggestedEdit={suggestedEdit}
                    />
                  </Panel>
                </>
              )}
            </PanelGroup>
          </Panel>
          {isElectron && terminalOpen && (
            <>
              <PanelResizeHandle
                style={{
                  height: 1,
                  backgroundColor: 'grey',
                  opacity: 0.4,
                  cursor: 'row-resize',
                }}
              />
              <Panel
                defaultSize={28}
                minSize={16}
                maxSize={60}
                style={{ overflow: 'hidden' }}
              >
                <TerminalPanel
                  open={terminalOpen}
                  onOpenChange={setTerminalOpen}
                  showFloatingButton={false}
                />
              </Panel>
            </>
          )}
        </PanelGroup>
      </main>
    </Box>
  );
}
