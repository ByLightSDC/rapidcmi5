import '@testing-library/jest-dom';
import { createTheme, ThemeOptions, ThemeProvider } from '@mui/material';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createFsFromVolume, Volume } from 'memfs';
import { Provider } from 'react-redux';
import YAML from 'yaml';
import { defaultCourseData } from '@rapid-cmi5/ui';

import { GitContextProvider } from '../../state/session/GitContext';
import {
  FolderPermissionError,
  FolderUnavailableError,
  KeptFileError,
  StalledWriteError,
} from '../../services/storage/folderStore';
import { GitFS } from '../../services/storage/fileSystem';
import { createNewFsInstance } from '../../services/storage/gitFsInstance';
import { fsType, RepoAccessObject } from '../../services/storage/repository';
import { store } from '../../state/store/store';
import FolderTroubleNotice from './FolderTroubleNotice';
import SelectProjectHomePage from './SelectProject';

const mockToaster = jest.fn();
jest.mock('@rapid-cmi5/ui', () => ({
  ...jest.requireActual('@rapid-cmi5/ui'),
  useToaster: () => mockToaster,
}));
jest.mock('../../state/dialogs/useRC5Prompts', () => ({
  useRC5Prompts: () => ({}),
}));

const theme = createTheme({ gradients: {}, button: {} } as ThemeOptions);
const recentProject = {
  id: 'recent-1',
  name: 'field-course',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastAccessed: '2026-01-01T00:00:00.000Z',
  isValid: true,
  remoteUrl: '',
};
const moved: RepoAccessObject = {
  fileSystemType: fsType.localFileSystem,
  folderKey: 'key',
  repoName: 'moved-course',
};

let gitFs: GitFS;
let confirmed: jest.Mock;
const click = async (name: string | RegExp) =>
  fireEvent.click(await screen.findByRole('button', { name }));
const problem = () => screen.findByTestId('folder-problem-panel');

beforeEach(() => {
  mockToaster.mockClear();
  gitFs = createNewFsInstance(false);
  gitFs.fs = createFsFromVolume(
    Volume.fromJSON({
      '/localFileSystem/key/moved-course/safety/RC5.yaml':
        YAML.stringify(defaultCourseData),
    }),
  );
  jest
    .spyOn(gitFs, 'getRecentProjects')
    .mockResolvedValue([
      recentProject,
      { ...recentProject, id: 'recent-2', name: 'safety-course' },
    ]);
  jest.spyOn(gitFs, 'removeRecentProject').mockResolvedValue(undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  confirmed = jest.fn();
  // The folder is not opened after the answer, which other tests cover.
  jest.spyOn(gitFs, 'locateLocalRepo').mockImplementation(async (_, ask) => {
    confirmed(await ask(moved));
    throw new DOMException('Another folder was chosen', 'AbortError');
  });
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

afterEach(() => jest.restoreAllMocks());

it('keeps a project without permission, and asks again after a click', async () => {
  const opening = jest
    .spyOn(gitFs, 'openLocalRepo')
    .mockRejectedValue(new FolderPermissionError('field-course'));
  await click(/field-course/);

  expect(await problem()).toHaveTextContent(
    'RapidCMI5 needs permission to the folder "field-course" again.',
  );
  await click('Grant access');
  await waitFor(() => expect(opening).toHaveBeenCalledTimes(2));
  expect(opening).toHaveBeenLastCalledWith(
    'recent-1',
    expect.any(Function),
    expect.any(Function),
  );

  await click('Projects');
  expect(screen.queryByTestId('folder-problem-panel')).toBeNull();
  expect(gitFs.removeRecentProject).not.toHaveBeenCalled();
  expect(mockToaster).not.toHaveBeenCalled();
});

it('opens one project at a time, also when it is clicked twice', async () => {
  let fail = (_: Error) => undefined as void;
  const opening = jest
    .spyOn(gitFs, 'openLocalRepo')
    .mockImplementation(() => new Promise((_, reject) => (fail = reject)));
  await click(/field-course/);
  await waitFor(() => expect(opening).toHaveBeenCalledTimes(1));
  await click(/field-course/);
  expect(mockToaster).not.toHaveBeenCalled();
  await click(/safety-course/);
  expect(mockToaster).toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining('still being opened'),
    }),
  );
  fail(new FolderUnavailableError('field-course', 'missing'));
  await problem();
  expect(opening).toHaveBeenCalledTimes(1);

  // The author can try again once it has ended.
  await click(/field-course/);
  await waitFor(() => expect(opening).toHaveBeenCalledTimes(2));
  fail(new FolderUnavailableError('field-course', 'missing'));
  await problem();
});

it.each([
  ['Cancel', false],
  ['Use this folder', true],
])(
  'shows the courses of another folder, and passes on "%s"',
  async (button, answer) => {
    jest
      .spyOn(gitFs, 'openLocalRepo')
      .mockRejectedValue(new FolderUnavailableError('field-course', 'missing'));
    await click(/field-course/);
    expect(await problem()).toHaveTextContent(
      'It may have been moved, or its drive may not be connected.',
    );

    await click('Choose folder');
    const dialog = await screen.findByTestId('confirm-folder-dialog');
    expect(dialog).toHaveTextContent('moved-course');
    expect(dialog).toHaveTextContent('safety');
    expect(confirmed).not.toHaveBeenCalled();

    await click(button);
    await waitFor(() => expect(confirmed).toHaveBeenCalledWith(answer));
    // Nothing was opened, so the author can still choose.
    expect(await problem()).toBeInTheDocument();
    expect(gitFs.removeRecentProject).not.toHaveBeenCalled();
  },
);

it('keeps the project when another folder cannot be opened in its place', async () => {
  jest
    .spyOn(gitFs, 'openLocalRepo')
    .mockRejectedValue(new FolderUnavailableError('field-course', 'missing'));
  jest
    .spyOn(gitFs, 'locateLocalRepo')
    .mockRejectedValue(new Error('There is no Git folder.'));
  await click(/field-course/);
  await problem();

  await click('Choose folder');
  await waitFor(() =>
    expect(mockToaster).toHaveBeenCalledWith(
      expect.objectContaining({
        message: expect.stringContaining('There is no Git folder.'),
      }),
    ),
  );
  expect(gitFs.removeRecentProject).not.toHaveBeenCalled();
  expect(await problem()).toHaveTextContent('"field-course"');
});

it('keeps a project that does not open for an unknown reason', async () => {
  jest
    .spyOn(gitFs, 'openLocalRepo')
    .mockRejectedValue(new DOMException('Unknown', 'UnknownError'));
  await click(/field-course/);
  await waitFor(() => expect(mockToaster).toHaveBeenCalled());
  expect(gitFs.removeRecentProject).not.toHaveBeenCalled();
  expect(mockToaster).not.toHaveBeenCalledWith(
    expect.objectContaining({
      message: expect.stringContaining('moved or deleted'),
    }),
  );
});

it('offers the text of a stalled save, for which no permission helps', () => {
  const onDownload = jest.fn();
  const { getByTestId } = render(
    <FolderTroubleNotice
      trouble={new StalledWriteError('/a.md', Promise.resolve())}
      access="needed"
      onGrant={jest.fn()}
      onDownload={onDownload}
    />,
  );
  expect(getByTestId('folder-trouble-notice')).not.toHaveTextContent(
    'Grant access',
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Download my latest edits' }),
  );
  expect(onDownload).toHaveBeenCalled();
});

it('names a file that stayed when its folder was moved', () => {
  render(
    <FolderTroubleNotice
      trouble={new KeptFileError(['lesson/a.md'], 'other')}
      access="needed"
      onGrant={jest.fn()}
      onDownload={jest.fn()}
    />,
  );
  const notice = screen.getByTestId('folder-trouble-notice');
  expect(notice).toHaveTextContent('Some files were kept');
  expect(notice).toHaveTextContent('"lesson/a.md"');
});
