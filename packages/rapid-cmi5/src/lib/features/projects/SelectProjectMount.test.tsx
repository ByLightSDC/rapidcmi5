import { createTheme, ThemeOptions, ThemeProvider } from '@mui/material';
import { fireEvent, render, screen } from '@testing-library/react';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import { GitContextProvider } from '../../state/session/GitContext';
import { BrowserStore } from '../../services/storage/browserStore';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { projectsOn } from '../../services/storage/test/browserProjects';
import { setCurrentRepo } from '../../state/store/repoManagerReducer';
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

const theme = createTheme({ gradients: {} } as ThemeOptions);

describe('launching the sandbox', () => {
  let gitFs: GitFS;

  beforeEach(() => {
    jest.clearAllMocks();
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
      .spyOn(BrowserStore, 'open')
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
    jest
      .spyOn(BrowserStore, 'open')
      .mockResolvedValue(projectsOn(() => gitFs.fs));
    jest
      .mocked(navigator.storage.getDirectory)
      .mockRejectedValueOnce(new Error('The cache is blocked'));
    renderPage();

    await launch();

    expect(gitFs.isBrowserFsLoaded).toBe(true);
    expect(await sandboxExists()).toBe(true);
    expect(mockToaster).not.toHaveBeenCalled();
  });
});
