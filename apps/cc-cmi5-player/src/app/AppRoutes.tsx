import AuManager from './session/AuManager';
import NoAuManager from './session/NoAuManager';
import ProgressToaster from './components/ProgressToaster';
import UnitResultDialog from './components/UnitResultDialog';
import { BrowserRouter as Router } from 'react-router';
import { Box, GlobalStyles, Theme } from '@mui/material';
import { config, cssVariables, productTokens } from '@rapid-cmi5/ui';

// Strip trailing slash so relative fetches (e.g. ../RC5.yaml) resolve against
// the test course layout.
const TEST_MODE_BASENAME = config.PLAYER_PUBLIC_PATH.replace(/\/$/, '');

// The style sheets read the product colours and fonts from these variables. They sit
// on the document root so that menus, dialogs and tooltips, which are drawn outside
// the app element, read them too.
const rootVariables = (theme: Theme) => ({
  ':root': cssVariables(productTokens, theme.palette.mode),
});

export default function AppRoutes() {
  const searchParams = new URLSearchParams(window.location.search);
  const hasConsoleTab = searchParams.has('console');
  const isTestMode = searchParams.get('fetch') === 'test';

  return (
    <Router basename={isTestMode ? TEST_MODE_BASENAME : undefined}>
      <GlobalStyles styles={rootVariables} />
      <Box
        id="app"
        className="flex h-screen w-screen"
        sx={{ bgcolor: 'background.default', color: 'text.primary' }}
      >
        {hasConsoleTab ? <NoAuManager /> : <AuManager />}

        <UnitResultDialog />
        <ProgressToaster />
      </Box>
    </Router>
  );
}
