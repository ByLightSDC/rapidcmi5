import { createTheme, ThemeOptions, ThemeProvider } from '@mui/material';
import { render, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { GitContextProvider } from '../../state/session/GitContext';
import { store } from '../../state/store/store';
import SelectProjectHomePage from './SelectProject';

const mockToaster = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToaster,
}));
jest.mock('../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({}),
}));

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  jest.restoreAllMocks();
});

it('tells the author on desktop that the recent projects could not be read', async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  Reflect.set(window, 'fsApi', {
    closeProject: async () => undefined,
    getRecentProjects: () => Promise.reject(new Error('EACCES')),
  });
  createNewFsInstance(true);
  render(
    <Provider store={store}>
      <ThemeProvider theme={createTheme({ gradients: {} } as ThemeOptions)}>
        <GitContextProvider>
          <SelectProjectHomePage />
        </GitContextProvider>
      </ThemeProvider>
    </Provider>,
  );

  await waitFor(() =>
    expect(mockToaster).toHaveBeenCalledWith(
      expect.objectContaining({
        message:
          'Could not load recent projects: RapidCMI5 could not read its list. Your projects are not affected.',
        severity: 'warning',
      }),
    ),
  );
});
