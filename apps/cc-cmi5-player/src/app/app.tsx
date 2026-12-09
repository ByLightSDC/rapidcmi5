/* Material */
import { NotificationsProvider } from '@toolpad/core';
import AppRoutes from './AppRoutes';

import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import { CoursePresentationProvider, themeColor } from '@rapid-cmi5/ui';
import { playerDarkTheme, playerLightTheme } from './styles/playerTheme';
import { useSelector } from 'react-redux';
import { alpha, GlobalStyles, Theme } from '@mui/material';
import { courseDataSel, orgThemeSel } from './redux/auReducer';

const scrollbarStyles = (theme: Theme) => {
  const thumb = alpha(theme.palette.text.secondary, 0.35);
  const thumbHover = alpha(theme.palette.text.secondary, 0.6);
  return {
    '*::-webkit-scrollbar': { width: '10px', height: '10px' },
    '*::-webkit-scrollbar-track': { backgroundColor: 'transparent' },
    '*::-webkit-scrollbar-corner': { backgroundColor: 'transparent' },
    '*::-webkit-scrollbar-thumb': {
      backgroundColor: thumb,
      backgroundClip: 'padding-box',
      border: '2px solid transparent',
      borderRadius: '999px',
      minHeight: '40px',
    },
    '*::-webkit-scrollbar-thumb:hover': { backgroundColor: thumbHover },
    '*::-webkit-scrollbar-thumb:active': {
      backgroundColor: theme.palette.primary.main,
    },
    '@supports not selector(::-webkit-scrollbar)': {
      '*': {
        scrollbarWidth: 'thin',
        scrollbarColor: `${thumb} transparent`,
      },
    },
  };
};

export function App() {
  const themeMode = useSelector(themeColor);
  const courseData = useSelector(courseDataSel);
  const orgTheme = useSelector(orgThemeSel);
  return (
    <CoursePresentationProvider
      themeMode={themeMode}
      baseDarkTheme={playerDarkTheme}
      baseLightTheme={playerLightTheme}
      orgTheme={orgTheme}
      courseTheme={courseData?.courseTheme}
    >
      <GlobalStyles styles={scrollbarStyles} />
      <LocalizationProvider dateAdapter={AdapterDateFns}>
        <NotificationsProvider
          slotProps={{
            snackbar: {
              anchorOrigin: { vertical: 'bottom', horizontal: 'right' },
            },
          }}
        >
          <AppRoutes />
        </NotificationsProvider>
      </LocalizationProvider>
    </CoursePresentationProvider>
  );
}

export default App;
