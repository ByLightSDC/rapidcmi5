import { createTheme, ThemeOptions, ThemeProvider } from '@mui/material';
import { fireEvent, render, screen } from '@testing-library/react';
import { IndexedDB } from '@zenfs/dom';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import { GitContextProvider } from '../../course-builder/GitViewer/session/GitContext';
import { GitFS } from '../../course-builder/GitViewer/utils/fileSystem';
import { createNewFsInstance } from '../../course-builder/GitViewer/utils/gitFsInstance';
import {
  fsType,
  setCurrentFileSystemType,
  setCurrentRepo,
} from '../../../redux/repoManagerReducer';
import { store } from '../../../redux/store';
import SelectProjectHomePage from './SelectProject';

const mockToaster = jest.fn();

jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToaster,
}));
jest.mock('../modals/useRC5Prompts', () => ({
  useRC5Prompts: () => ({}),
}));

const theme = createTheme({ gradients: {} } as ThemeOptions);

describe('launching the sandbox', () => {
  let gitFs: GitFS;

  beforeEach(() => {
    jest.clearAllMocks();
    store.dispatch(setCurrentFileSystemType(fsType.inBrowser));
    store.dispatch(setCurrentRepo(null));
    gitFs = createNewFsInstance(false);
    // This stands in for the in-memory root that is writable without a mount.
    gitFs.fs = createFsFromVolume(new Volume());
    jest.spyOn(gitFs, 'getRecentProjects').mockResolvedValue([]);
  });

  afterEach(() => jest.restoreAllMocks());

  async function launch() {
    const button = await screen.findByRole('button', {
      name: 'Launch Sandbox',
    });
    fireEvent.click(button);
    await screen.findByRole('button', { name: 'Launching Sandbox...' });
    await screen.findByRole(
      'button',
      { name: 'Launch Sandbox' },
      { timeout: 10_000 },
    );
  }

  const sandboxExists = () => gitFs.dirExists('/inBrowser/sandbox');

  function renderPage() {
    render(
      <Provider store={store}>
        <ThemeProvider theme={theme}>
          <GitContextProvider>
            <SelectProjectHomePage />
          </GitContextProvider>
        </ThemeProvider>
      </Provider>,
    );
  }

  it('stops with a message, on every attempt, when the project storage cannot be mounted', async () => {
    jest
      .mocked(IndexedDB.create)
      .mockRejectedValue(new Error('Storage is blocked'));
    renderPage();

    for (let attempt = 0; attempt < 2; attempt++) {
      mockToaster.mockClear();
      await launch();

      expect(await sandboxExists()).toBe(false);
      expect(store.getState().repoManager.repoAccessObject).toBeNull();
      expect(mockToaster).toHaveBeenCalledWith(
        expect.objectContaining({
          severity: 'error',
          message: expect.stringContaining('Storage is blocked'),
        }),
      );
    }
  });

  it('opens the sandbox from the project storage when only the cache fails', async () => {
    jest.mocked(IndexedDB.create).mockResolvedValue({} as never);
    jest
      .mocked(navigator.storage.getDirectory)
      .mockRejectedValueOnce(new Error('The cache is blocked'));
    renderPage();

    await launch();

    expect(gitFs.isBrowserFsLoaded).toBe(true);
    expect(await sandboxExists()).toBe(true);
    expect(mockToaster).not.toHaveBeenCalled();
  });

  it('creates the sandbox in the browser storage after a local project was open', async () => {
    jest.mocked(IndexedDB.create).mockResolvedValue({} as never);
    store.dispatch(setCurrentFileSystemType(fsType.localFileSystem));
    renderPage();

    await launch();

    const sandbox = { repoName: 'sandbox', fileSystemType: fsType.inBrowser };
    expect(await gitFs.fileExists(sandbox, 'sandbox/RC5.yaml')).toBe(true);
    expect(await gitFs.dirExists('/localFileSystem/sandbox')).toBe(false);
  });
});
