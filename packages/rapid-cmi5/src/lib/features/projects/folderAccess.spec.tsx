import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { Provider } from 'react-redux';

import { GitFS } from '../../services/storage/fileSystem';
import { FolderPermissionError } from '../../services/storage/folderStore';
import {
  fsType,
  getRepoPath,
  RepoAccessObject,
} from '../../services/storage/repository';
import { useStorageOwnership } from '../../state/session/useStorageOwnership';
import { setCurrentRepo } from '../../state/store/repoManagerReducer';
import { store } from '../../state/store/store';
import FolderTroubleNotice from './FolderTroubleNotice';

const place = (folderKey: string): RepoAccessObject => ({
  fileSystemType: fsType.localFileSystem,
  folderKey,
  repoName: folderKey,
});
const [first, second] = [place('first'), place('second')];

let gitFs: GitFS;
let report: (r: RepoAccessObject) => void;
/** The answers of the browser to the requests that were made, in order. */
let answers: { allow: (is: boolean) => void; fail: (e: Error) => void }[];

function Notice() {
  const { folderTrouble, restoreAccess, folderAccess } = useStorageOwnership(
    gitFs,
    () => undefined,
  );
  return folderTrouble ? (
    <FolderTroubleNotice
      trouble={folderTrouble}
      access={folderAccess}
      onGrant={restoreAccess}
      onDownload={() => undefined}
    />
  ) : null;
}
const notice = () => screen.queryByTestId('folder-trouble-notice');
const grant = () => screen.getByRole('button', { name: 'Grant access' });
const open = (r: RepoAccessObject) =>
  act(() => {
    store.dispatch(setCurrentRepo(r));
  });

beforeEach(async () => {
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  gitFs = new GitFS(false);
  answers = [];
  gitFs.onFolderTrouble = (listener) => {
    report = (r) =>
      act(() =>
        listener(new FolderPermissionError(r.repoName), getRepoPath(r)),
      );
    return () => undefined;
  };
  gitFs.restoreAccess = () =>
    new Promise((resolve, reject) =>
      answers.push({ allow: resolve, fail: reject }),
    );
  await open(first);
  render(
    <Provider store={store}>
      <Notice />
    </Provider>,
  );
});
afterEach(() => jest.restoreAllMocks());

it('shows only the trouble of the project that is open', async () => {
  report(second);
  expect(notice()).toBeNull();
  report(first);
  expect(notice()).toHaveTextContent('"first"');
  await open(place('third'));
  expect(notice()).toBeNull();
});

it('does not let a late answer for one project hide the trouble of another', async () => {
  report(first);
  fireEvent.click(grant());
  await open(second);
  report(second);
  await act(async () => answers[0].allow(true));
  expect(notice()).toHaveTextContent('"second"');
});

it('asks once at a time, and is gone once access is allowed', async () => {
  report(first);
  fireEvent.click(grant());
  fireEvent.click(grant());
  expect(answers).toHaveLength(1);
  expect(grant()).toBeDisabled();
  await act(async () => answers[0].allow(true));
  expect(notice()).toBeNull();
});

it.each([
  ['refuses', (answer: (typeof answers)[0]) => answer.allow(false)],
  ['fails', (answer: (typeof answers)[0]) => answer.fail(Error('Not now.'))],
])('says so when the request %s, and can ask again', async (_, end) => {
  report(first);
  fireEvent.click(grant());
  await act(async () => end(answers[0]));
  expect(notice()).toHaveTextContent('Access was not granted.');
  fireEvent.click(grant());
  expect(answers).toHaveLength(2);
});
