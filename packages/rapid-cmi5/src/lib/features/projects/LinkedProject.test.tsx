import { createTheme, ThemeOptions, ThemeProvider } from '@mui/material';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { GitContextProvider } from '../../state/session/GitContext';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import {
  LoadingState,
  setCurrentRepo,
} from '../../state/store/repoManagerReducer';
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

// The desktop app is replaced where the window calls it, with the text that
// Electron makes of an error of the main process.
const reason =
  'The project folder "linked" is a link to another place. Nothing was changed.';
const refused = (channel: string, name = 'LinkedProjectError', text = reason) =>
  new Error(`Error invoking remote method '${channel}': ${name}: ${text}`);

const theme = createTheme({ gradients: {} } as ThemeOptions);
const stat = jest.fn();
const openProject = jest.fn();
const addRecentProject = jest.fn();
const removeRecentProject = jest.fn();
const chooseProject = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  store.dispatch(setCurrentRepo(null));
  stat.mockResolvedValue({ isDirectory: true });
  openProject.mockResolvedValue(true);
  const project = {
    id: 'linked',
    name: 'linked',
    lastAccessed: '2026-01-01T00:00:00.000Z',
    isValid: true,
  };
  let recent = [project];
  removeRecentProject.mockImplementation(async () => {
    recent = [];
  });
  // Any other call, such as a write, is missing here and fails the case.
  Reflect.set(window, 'fsApi', {
    stat,
    openProject,
    addRecentProject,
    removeRecentProject,
    chooseProject,
    getRecentProjects: async () => recent,
  });
  createNewFsInstance(true);
  render(
    <Provider store={store}>
      <ThemeProvider theme={theme}>
        <GitContextProvider>
          <SelectProjectHomePage />
        </GitContextProvider>
      </ThemeProvider>
    </Provider>,
  );
});

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  jest.restoreAllMocks();
});

const toast = () =>
  waitFor(() => {
    expect(mockToaster).toHaveBeenCalled();
    return mockToaster.mock.calls[0][0];
  });

it('keeps a recent project that is a link, and says why it does not open', async () => {
  openProject.mockRejectedValue(refused('fs:openProject'));

  fireEvent.click(await screen.findByText('linked'));

  expect(await toast()).toMatchObject({
    message: `Open repository failed: ${reason}`,
    severity: 'error',
  });
  expect(screen.queryByText('linked')).not.toBeNull();
  expect(removeRecentProject).not.toHaveBeenCalled();
  expect(store.getState().repoManager.repoAccessObject).toBeNull();
});

it('says why a chosen project that is a link does not open', async () => {
  chooseProject.mockRejectedValue(refused('fs:chooseProject'));

  fireEvent.click(await screen.findByTestId('open-repo-button'));

  expect(await toast()).toMatchObject({
    message: `Open repository failed: ${reason}`,
    severity: 'error',
  });
  expect(store.getState().repoManager.repoAccessObject).toBeNull();
});

it('still drops a recent project that fails to open for another reason', async () => {
  openProject.mockRejectedValue(refused('fs:openProject', 'Error', 'gone'));

  fireEvent.click(await screen.findByText('linked'));

  expect((await toast()).message).toContain('has been moved or deleted');
  await waitFor(() => expect(screen.queryByText('linked')).toBeNull());
});

it('keeps a recent project that the author leaves to another app, and says nothing', async () => {
  openProject.mockResolvedValue(false);

  fireEvent.click(await screen.findByText('linked'));

  await waitFor(() => expect(openProject).toHaveBeenCalledWith('linked'));
  await waitFor(() =>
    expect(store.getState().repoManager.loadingState).toBe(LoadingState.loaded),
  );
  expect(mockToaster).not.toHaveBeenCalled();
  expect(screen.queryByText('linked')).not.toBeNull();
  expect(addRecentProject).not.toHaveBeenCalled();
  expect(removeRecentProject).not.toHaveBeenCalled();
  expect(store.getState().repoManager.repoAccessObject).toBeNull();
});
