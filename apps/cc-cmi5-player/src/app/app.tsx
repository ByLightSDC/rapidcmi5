/* Material */
import AppRoutes from './AppRoutes';

import { LocalizationProvider } from '@mui/x-date-pickers';
import { AdapterDateFns } from '@mui/x-date-pickers/AdapterDateFns';
import {
  AppNotificationsProvider,
  CoursePresentationProvider,
  learnerLayout,
  productTokens,
  scrollbarStyles,
  themeColor,
} from '@rapid-cmi5/ui';
import { useSelector } from 'react-redux';
import { GlobalStyles, Theme } from '@mui/material';
import { courseDataSel, orgThemeSel } from './redux/auReducer';

const playerStyles = (theme: Theme) => ({
  ...scrollbarStyles,
  body: {
    '--rc-message-bottom': `${learnerLayout.footer + learnerLayout.lab.statusHeight + productTokens.space.page}px`,
  },
  '.mdxeditor-root-contenteditable audio': {
    colorScheme: theme.palette.mode,
    height: theme.spacing(8.25),
  },
});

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
