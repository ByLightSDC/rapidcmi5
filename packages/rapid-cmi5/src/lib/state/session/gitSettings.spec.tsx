import { ThemeProvider } from '@mui/material/styles';
import { NotificationsProvider } from '@toolpad/core';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import * as git from 'isomorphic-git';
import { createFsFromVolume, Volume } from 'memfs';
import { PropsWithChildren, useContext, useState } from 'react';
import { Provider } from 'react-redux';
import { lightTheme } from '@rapid-cmi5/ui';
import { GitConfigForm } from '../../design-tools/course-builder/modals/git/GitConfigForm';
import { commitFiles, type CommitPlace } from '../../services/git/commitRules';
import { getGitDirectory } from '../../services/git/gitMetadata';
import { getRepoPath } from '../../services/git/gitOperations';
import { GitFS } from '../../services/storage/fileSystem';
import { fsType } from '../../services/storage/repository';
import { setGitConfigModalId } from '../dialogs/constants';
import { store } from '../store/store';
import { GitContext } from './GitContext';
import { useGitOperations } from './useGitOperations';

const repo = { repoName: 'course', fileSystemType: fsType.localFileSystem };
const dir = getRepoPath(repo);
const author = { authorName: 'Editor', authorEmail: 'editor@example.com' };
const remotes = ['upstream', 'origin'].map((remote) => ({
  remote,
  url: `https://example.com/${remote}.git`,
}));
const originalApi = window.fsApi;
afterEach(() => {
  window.fsApi = originalApi;
});

describe.each(['picked folder', 'desktop'])('Git settings in a %s', (host) => {
  async function open(count: number, configured = remotes) {
    const desktop = host === 'desktop';
    const fs = createFsFromVolume(new Volume());
    const project = { fs, dir, gitdir: getGitDirectory(dir, desktop) };
    const storage = new GitFS(desktop);
    storage.fs = fs;
    if (desktop) {
      Reflect.set(window, 'fsApi', {
        getGitConfig: (dir: string, path: string) =>
          git.getConfig({ fs, dir, path }),
        setGitConfig: (dir: string, path: string, value: string) =>
          git.setConfig({ fs, dir, path, value }),
        listRepoRemotes: (dir: string) => git.listRemotes({ fs, dir }),
        gitAddRemote: (dir: string, url: string) =>
          git.addRemote({ fs, dir, remote: 'origin', url }),
        getStatus: (dir: string) => git.statusMatrix({ fs, dir }),
        isInMerge: async () => false,
        gitCommit: (
          dir: string,
          message: string,
          name: string,
          email: string,
          from: CommitPlace,
        ) =>
          commitFiles(
            { git, fs, dir, gitdir: `${dir}/.git` },
            { from, message, author: { name, email } },
          ),
      });
    }
    await git.init({ ...project, defaultBranch: 'main' });
    for (const remote of configured.slice(0, count))
      await git.addRemote({ ...project, ...remote });
    await git.setConfig({
      ...project,
      path: 'user.name',
      value: author.authorName,
    });
    await git.setConfig({
      ...project,
      path: 'user.email',
      value: author.authorEmail,
    });
    const { result } = renderHook(() => useGitOperations(storage, repo), {
      wrapper: ({ children }: PropsWithChildren) => (
        <Provider store={store}>{children}</Provider>
      ),
    });
    await act(async () => result.current.resolveGitConfig(repo));
    expect(result.current.currentGitConfig.remoteRepoUrl).toBe(
      count ? configured[0].url : '',
    );
    return { project, result };
  }

  it.each([0, 1, 2])(
    'commits without changing the %i configured remotes',
    async (count) => {
      const { project, result } = await open(count);
      project.fs.writeFileSync(dir + '/slide.md', 'New slide');
      await git.add({ ...project, filepath: 'slide.md' });
      await result.current.commit({ ...author, commitMessage: 'Add slide' });
      const [{ commit }] = await git.log(project);
      expect(commit.message).toBe('Add slide\n');
      expect(commit.author).toMatchObject({
        name: author.authorName,
        email: author.authorEmail,
      });
      expect(await git.listRemotes(project)).toEqual(remotes.slice(0, count));
    },
  );

  it('does not restore a remote removed after opening the project', async () => {
    const { project, result } = await open(1);
    await git.deleteRemote({ ...project, remote: 'upstream' });
    await result.current.commit({
      authorName: 'New Author',
      authorEmail: 'new@example.com',
      commitMessage: 'Change author',
    });
    expect(await git.getConfig({ ...project, path: 'user.name' })).toBe(
      'New Author',
    );
    expect(await git.getConfig({ ...project, path: 'user.email' })).toBe(
      'new@example.com',
    );
    expect(await git.listRemotes(project)).toEqual([]);
  });

  async function showSettings(configured = remotes) {
    const { project, result } = await open(2, configured);

    function Settings() {
      const context = useContext(GitContext);
      const [closed, setClosed] = useState(false);
      if (closed) return null;
      return (
        <GitContext.Provider
          value={{
            ...context,
            isRepoConnectedToRemote: true,
            handleGitSetConfig: (req) => result.current.setConfig(repo, req),
          }}
        >
          <GitConfigForm
            defaultData={result.current.currentGitConfig}
            modalObj={{ type: setGitConfigModalId, id: null, name: null }}
            handleCloseModal={() => setClosed(true)}
            handleModalAction={() => setClosed(true)}
          />
        </GitContext.Provider>
      );
    }
    render(
      <Provider store={store}>
        <ThemeProvider theme={lightTheme}>
          <NotificationsProvider>
            <Settings />
          </NotificationsProvider>
        </ThemeProvider>
      </Provider>,
    );
    expect(screen.getByTestId('field-remoteRepoUrl')).toHaveProperty(
      'value',
      configured[0].url,
    );
    const save = screen.getByRole('button', { name: 'Save' });
    await waitFor(() => expect(save).toHaveProperty('disabled', false));
    return { project, result, save };
  }

  it('shows an email example when the author email is empty', async () => {
    await showSettings();
    const email = screen.getByTestId('field-authorEmail');
    fireEvent.change(email, { target: { value: '' } });
    expect(email).toHaveProperty('placeholder', 'name@example.com');
  });

  it('refuses a mistyped email and keeps the one of the project', async () => {
    const { project, save } = await showSettings();
    const email = screen.getByTestId('field-authorEmail');
    fireEvent.change(email, { target: { value: 'editor@example' } });
    fireEvent.blur(email);
    await screen.findByText('Enter an email address such as name@example.com.');
    expect(save).toHaveProperty('disabled', true);
    fireEvent.change(email, { target: { value: ' new@example.com ' } });
    await waitFor(() => expect(save).toHaveProperty('disabled', false));
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await git.getConfig({ ...project, path: 'user.email' })).toBe(
      'new@example.com',
    );
  });

  it('saves Project Settings with the displayed upstream URL before origin', async () => {
    const { project, save } = await showSettings();
    fireEvent.click(save);
    expect((await screen.findByRole('alert')).textContent).toBe(
      'Project settings saved',
    );
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await git.listRemotes(project)).toEqual(remotes);
  });

  it.each(['https://example.com/other.git', ''])(
    'keeps the author and explains why the remote cannot change to "%s"',
    async (url) => {
      const { project, result, save } = await showSettings();
      fireEvent.change(screen.getByTestId('field-authorName'), {
        target: { value: 'New Editor' },
      });
      fireEvent.change(screen.getByTestId('field-remoteRepoUrl'), {
        target: { value: url },
      });
      fireEvent.click(save);
      expect((await screen.findByRole('alert')).textContent).toContain(
        'Your name and email were saved. The remote repository URL cannot be changed here.',
      );
      expect(result.current.currentGitConfig).toMatchObject({
        authorName: 'New Editor',
        remoteRepoUrl: remotes[0].url,
      });
      expect(await git.getConfig({ ...project, path: 'user.name' })).toBe(
        'New Editor',
      );
      expect(await git.listRemotes(project)).toEqual(remotes);
    },
  );

  it('saves the author with the same local remote accepted by Clone', async () => {
    const local = [
      { remote: 'origin', url: 'http://127.0.0.1:4780/course.git' },
    ];
    const { project, save } = await showSettings(local);
    fireEvent.change(screen.getByTestId('field-authorName'), {
      target: { value: 'New Editor' },
    });
    const url = screen.getByTestId('field-remoteRepoUrl');
    fireEvent.change(url, {
      target: { value: 'http://127.0.0.1:4780/other.git' },
    });
    fireEvent.blur(url);
    await screen.findByText(/Must be Valid URL/);
    expect(save).toHaveProperty('disabled', true);
    fireEvent.change(url, { target: { value: local[0].url } });
    await waitFor(() => expect(save).toHaveProperty('disabled', false));
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await git.getConfig({ ...project, path: 'user.name' })).toBe(
      'New Editor',
    );
    expect(await git.listRemotes(project)).toEqual(local);
  });
});
