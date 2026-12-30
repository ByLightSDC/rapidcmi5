/* Material */
import AppRoutes from './AppRoutes';

import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import {
  AppNotificationsProvider,
  CoursePresentationProvider,
  learnerLayout,
  productTokens,
  themeColor,
} from '@rapid-cmi5/ui';
import { useSelector } from 'react-redux';
import { alpha, GlobalStyles, Theme } from '@mui/material';
import { courseDataSel, orgThemeSel } from './redux/auReducer';

const playerStyles = (theme: Theme) => {
  const thumb = alpha(theme.palette.text.secondary, 0.35);
  const thumbHover = alpha(theme.palette.text.secondary, 0.6);
  return {
    '.MuiSnackbar-anchorOriginBottomCenter': {
      marginBottom: learnerLayout.footer,
    },
    '.mdxeditor-root-contenteditable audio': {
      colorScheme: theme.palette.mode,
      height: theme.spacing(8.25),
    },
    '*::-webkit-scrollbar': {
      width: theme.spacing(1.25),
      height: theme.spacing(1.25),
    },
    '*::-webkit-scrollbar-track': { backgroundColor: 'transparent' },
    '*::-webkit-scrollbar-corner': { backgroundColor: 'transparent' },
    '*::-webkit-scrollbar-thumb': {
      backgroundColor: thumb,
      backgroundClip: 'padding-box',
      border: 'var(--rc-focus-width) solid transparent',
      borderRadius: '100vmax',
      minHeight: productTokens.minHeight.control,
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
      orgTheme={orgTheme}
      courseTheme={courseData?.courseTheme}
    >
      <GlobalStyles styles={playerStyles} />
      <LocalizationProvider dateAdapter={AdapterDateFns}>
        <AppNotificationsProvider>
          <AppRoutes />
        </AppNotificationsProvider>
      </LocalizationProvider>
    </CoursePresentationProvider>
  );
}

export default App;
