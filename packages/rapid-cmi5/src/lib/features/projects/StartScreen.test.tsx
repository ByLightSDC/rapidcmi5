import { configureStore } from '@reduxjs/toolkit';
import { ProductThemeProvider } from '@rapid-cmi5/ui';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';
import { GitOperations } from '../../services/git/gitOperations';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { GitContextProvider } from '../../state/session/GitContext';
import courseBuilder from '../../state/store/courseBuilderReducer';
import repoManager from '../../state/store/repoManagerReducer';
import { StartScreen } from './StartScreen';

const mockPrompts = { promptCreateLocalRepo: jest.fn() };
jest.mock('../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => mockPrompts,
}));

const originalPicker = window.showDirectoryPicker;

beforeEach(() => {
  window.showDirectoryPicker = jest.fn();
});

afterEach(() => {
  window.showDirectoryPicker = originalPicker;
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

function renderProjects() {
  const fs = createNewFsInstance(false);
  let volume = new Volume();
  volume.mkdirSync('/inBrowser');
  fs.fs = createFsFromVolume(volume);
  // The browser publishes a tutorial only after all its files have been saved.
  const saving = new GitFS();
  fs.savesTogether = () => true;
  fs.inOneSave = async (_, work) => {
    const draft = Volume.fromJSON(volume.toJSON());
    saving.fs = createFsFromVolume(draft);
    const result = await work(saving);
    volume = draft;
    fs.fs = saving.fs;
    return result;
  };
  fs.isBrowserFsLoaded = true;
  jest.spyOn(fs, 'getRecentProjects').mockResolvedValue([]);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  const store = configureStore({ reducer: { courseBuilder, repoManager } });
  render(
    <Provider store={store}>
      <ProductThemeProvider preference="light">
        <GitContextProvider>
          <StartScreen />
        </GitContextProvider>
      </ProductThemeProvider>
    </Provider>,
  );
  const open = async (name = 'Open RapidCMI5 tutorial') => {
    await userEvent.click(await screen.findByRole('button', { name }));
    await waitFor(() => expect(screen.queryByText('Opening…')).toBeNull(), {
      timeout: 10_000,
    });
  };
  return { fs, saving, store, open };
}

it('says why the tutorial was not made, and makes it on the next try', async () => {
  const { fs, saving, open, store } = renderProjects();
  const write = jest
    .spyOn(saving, 'createFile')
    .mockRejectedValueOnce(new Error('Quota exceeded'));
  const git = new GitOperations(fs);
  await open();
  expect(
    await screen.findByText(
      "Couldn't open RapidCMI5 tutorial: Quota exceeded",
      {
        ignore: '[role="status"]',
      },
    ),
  ).toBeTruthy();
  expect(screen.queryByText('Opening the tutorial...')).toBeNull();
  expect(store.getState().repoManager.repoAccessObject).toBeNull();
  expect(await git.checkSandBox()).toBe(false);
  expect(await fs.fs.promises.readdir('/inBrowser')).toEqual([]);

  await open('Try again to open RapidCMI5 tutorial');
  expect(await git.checkSandBox()).toBe(true);
  expect(store.getState().repoManager.fileState.selectedCourse?.basePath).toBe(
    'sandbox',
  );
  expect(screen.queryByText(/^Couldn't open/)).toBeNull();
  const writes = write.mock.calls.length;

  // The tutorial that exists is opened as the author left it.
  await open();
  expect(write).toHaveBeenCalledTimes(writes);
});

it('covers the screen while the tutorial opens', async () => {
  const { saving, open } = renderProjects();
  let resume: () => void = () => undefined;
  const held = new Promise<void>((resolve) => (resume = resolve));
  const create = saving.createFile.bind(saving);
  jest.spyOn(saving, 'createFile').mockImplementation(async (...args) => {
    await held;
    return create(...args);
  });
  const opening = open();
  expect(await screen.findByText('Opening the tutorial...')).toBeTruthy();
  resume();
  await opening;
  expect(screen.queryByText('Opening the tutorial...')).toBeNull();
});

it('names the page', async () => {
  document.title = 'Networks · RapidCMI5';
  renderProjects();
  await screen.findByRole('button', { name: 'Open RapidCMI5 tutorial' });
  expect(document.title).toBe('Recent projects · RapidCMI5');
});

it.each([['New project', 'promptCreateLocalRepo']] as const)(
  'starts "%s" with its form',
  async (name, prompt) => {
    renderProjects();
    await userEvent.click(await screen.findByRole('button', { name }));
    expect(mockPrompts[prompt]).toHaveBeenCalledTimes(1);
  },
);

it('starts "Clone" with its dialog, which can be closed again', async () => {
  renderProjects();
  await userEvent.click(await screen.findByRole('button', { name: 'Clone' }));
  expect(
    await screen.findByRole('dialog', { name: 'Clone a project' }),
  ).toBeTruthy();
  await userEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(window.showDirectoryPicker).not.toHaveBeenCalled();
});

it.each([
  [
    'has no picker',
    () => Reflect.deleteProperty(window, 'showDirectoryPicker'),
  ],
  [
    'has a picker that cannot be called',
    () => Reflect.set(window, 'showDirectoryPicker', undefined),
  ],
])('turns off what needs a folder in a browser that %s', async (_, change) => {
  change();
  renderProjects();
  await screen.findByRole('button', { name: 'Open RapidCMI5 tutorial' });
  expect(screen.getByText('Needs Chrome or Edge on a computer')).toBeTruthy();
  for (const name of ['New project', 'Open folder', 'Clone']) {
    expect(screen.getByRole('button', { name })).toHaveProperty(
      'disabled',
      true,
    );
  }
});
