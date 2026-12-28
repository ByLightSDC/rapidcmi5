import { ProductThemeProvider } from '@rapid-cmi5/ui';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Provider } from 'react-redux';
import { GitContextProvider } from '../../state/session/GitContext';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import {
  LoadingState,
  setCurrentRepo,
} from '../../state/store/repoManagerReducer';
import { store } from '../../state/store/store';
import { StartScreen } from './StartScreen';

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
const refused = (
  channel: string,
  name = 'ProjectRefusedError',
  text = reason,
) => new Error(`Error invoking remote method '${channel}': ${name}: ${text}`);

const stat = jest.fn();
const projectLocation = jest.fn();
const openProject = jest.fn();
const addRecentProject = jest.fn();
const removeRecentProject = jest.fn();
const chooseProject = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  store.dispatch(setCurrentRepo(null));
  // What the link leads to is a browser project, which the window would offer
  // to convert if it looked there.
  stat.mockImplementation(async (path: string) =>
    path.endsWith('/.git') ? null : { isDirectory: true },
  );
  projectLocation.mockImplementation(async (name: string) => ({ name }));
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
    projectLocation,
    openProject,
    closeProject: async () => undefined,
    addRecentProject,
    removeRecentProject,
    chooseProject,
    getRecentProjects: async () => recent,
  });
  createNewFsInstance(true);
  render(
    <Provider store={store}>
      <ProductThemeProvider preference="light">
        <GitContextProvider>
          <StartScreen />
        </GitContextProvider>
      </ProductThemeProvider>
    </Provider>,
  );
});

afterEach(() => {
  Reflect.deleteProperty(window, 'fsApi');
  jest.restoreAllMocks();
});

/** The project is not opened, not looked into and still listed, and the author is told why. */
async function expectRefused(action: string) {
  expect(
    await screen.findByText(`${action}: ${reason}`, {
      ignore: '[role="status"]',
    }),
  ).toBeTruthy();
  expect(screen.queryByText('linked')).not.toBeNull();
  expect(screen.queryByTestId('repository-compatibility-dialog')).toBeNull();
  expect(stat).not.toHaveBeenCalled();
  expect(addRecentProject).not.toHaveBeenCalled();
  expect(removeRecentProject).not.toHaveBeenCalled();
  expect(store.getState().repoManager.repoAccessObject).toBeNull();
}

for (const [where, look] of [
  ['leads to a browser project', () => undefined],
  ['leads nowhere', () => stat.mockResolvedValue(null)],
] as const)
  it(`keeps a recent project whose link ${where}, and says why it does not open`, async () => {
    look();
    projectLocation.mockRejectedValue(refused('fs:projectLocation'));

    fireEvent.click(await screen.findByText('linked'));

    await expectRefused("Can't open linked");
    expect(projectLocation).toHaveBeenCalledWith('linked');
  });

it('says why a chosen project does not open', async () => {
  chooseProject.mockRejectedValue(refused('fs:chooseProject'));

  fireEvent.click(await screen.findByRole('button', { name: 'Open folder' }));

  await expectRefused("Couldn't open the folder");
});

it('says why a chosen project does not open when it changed after it was chosen', async () => {
  chooseProject.mockResolvedValue('linked');
  projectLocation.mockRejectedValue(refused('fs:projectLocation'));

  fireEvent.click(await screen.findByRole('button', { name: 'Open folder' }));

  await expectRefused("Couldn't open the folder");
});

it('keeps a recent project whose folder is gone until the author removes it', async () => {
  stat.mockResolvedValue(null);

  fireEvent.click(await screen.findByText('linked'));

  expect(
    await screen.findByText(/^Not found/, { ignore: '[role="status"]' }),
  ).toBeTruthy();
  expect(removeRecentProject).not.toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: /^Locate/ })).toBeNull();

  fireEvent.click(
    screen.getByRole('button', { name: 'Remove from list: linked' }),
  );
  await waitFor(() => expect(screen.queryByText('linked')).toBeNull());
  expect(removeRecentProject).toHaveBeenCalledWith('linked');
});

it('keeps a recent project that the author leaves to another app, and says nothing', async () => {
  stat.mockResolvedValue({ isDirectory: true });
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
