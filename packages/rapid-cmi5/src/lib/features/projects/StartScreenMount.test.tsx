import { ProductThemeProvider } from '@rapid-cmi5/ui';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';

import { GitContextProvider } from '../../state/session/GitContext';
import { BrowserStore } from '../../services/storage/browserStore';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { projectsOn } from '../../services/storage/test/browserProjects';
import { setCurrentRepo } from '../../state/store/repoManagerReducer';
import { store } from '../../state/store/store';
import { StartScreen } from './StartScreen';

jest.mock('../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({}),
}));

describe('opening the tutorial', () => {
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
      name: 'Open RapidCMI5 tutorial',
    });
    fireEvent.click(button);
    await screen.findByText('Opening…');
    await waitFor(() => expect(screen.queryByText('Opening…')).toBeNull(), {
      timeout: 10_000,
    });
  }

  const sandboxExists = () => gitFs.dirExists('/inBrowser/sandbox');

  function renderPage() {
    render(
      <Provider store={store}>
        <ProductThemeProvider preference="light">
          <GitContextProvider>
            <StartScreen />
          </GitContextProvider>
        </ProductThemeProvider>
      </Provider>,
    );
  }

  it('stops with a message, on every attempt, when the project storage cannot be mounted', async () => {
    jest
      .spyOn(BrowserStore, 'open')
      .mockRejectedValue(new Error('Storage is blocked'));
    renderPage();

    for (let attempt = 0; attempt < 2; attempt++) {
      await launch();

      expect(await sandboxExists()).toBe(false);
      expect(store.getState().repoManager.repoAccessObject).toBeNull();
      expect(
        screen.getByText(
          /^Couldn't open RapidCMI5 tutorial: .*Storage is blocked/,
          { ignore: '[role="status"]' },
        ),
      ).toBeTruthy();
    }
  });

  it('opens the tutorial from the project storage when only the cache fails', async () => {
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
    expect(screen.queryByText(/^Couldn't open/)).toBeNull();
  });
});
