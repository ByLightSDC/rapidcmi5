import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material/styles';
import { NotificationsProvider } from '@toolpad/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { defaultCloneRepoData, lightTheme } from '@rapid-cmi5/ui';
import {
  cloneRepoModalId,
  createLocalRepoModalId,
} from '../../../state/dialogs/constants';
import { CloneRepoForm } from './CloneRepoForm';
import { CreateLocalRepoForm } from './CreateLocalRepoForm';

const mockSubmit = jest.fn<Promise<void>, [object]>();

// The real context module loads the whole editor, and the forms only need their action.
jest.mock('../../../state/session/GitContext', () => ({
  GitContext: jest.requireActual('react').createContext({
    handleCreateLocalRepo: (req: object) => mockSubmit(req),
    handleCloneRepo: (req: object) => mockSubmit(req),
  }),
}));

const ann = { authorName: 'ann author', authorEmail: 'ann@example.com' };
const married = { authorName: 'ann married', authorEmail: 'ann@example.org' };
const nobody = { authorName: '', authorEmail: '' };

type Author = typeof ann;

const forms = {
  create: ({ author }: { author: Author }) => (
    <CreateLocalRepoForm
      defaultData={{ ...defaultCloneRepoData, repoRemoteUrl: '', ...author }}
      modalObj={{ type: createLocalRepoModalId, id: null, name: null }}
      handleCloseModal={jest.fn()}
      handleModalAction={jest.fn()}
    />
  ),
  clone: ({ author }: { author: Author }) => (
    <CloneRepoForm
      defaultData={{
        ...defaultCloneRepoData,
        repoRemoteUrl: 'https://example.com/group/demo.git',
        repoUsername: 'account',
        repoPassword: 'made-up',
        shallowClone: false,
        ...author,
      }}
      modalObj={{ type: cloneRepoModalId, id: null, name: null }}
      handleCloseModal={jest.fn()}
      handleModalAction={jest.fn()}
    />
  ),
};

describe.each(['create', 'clone'] as const)('the %s form', (kind) => {
  const Form = forms[kind];
  const withAuthor = (author: Author) => (
    <ThemeProvider theme={lightTheme}>
      <NotificationsProvider>
        <Form author={author} />
      </NotificationsProvider>
    </ThemeProvider>
  );

  /** Opens the form for Ann, who then types a project name. */
  async function openForm() {
    const { rerender } = render(withAuthor(ann));
    fireEvent.change(
      await screen.findByRole('textbox', { name: /New Project Name/ }),
      { target: { value: 'my-course' } },
    );
    await waitFor(() =>
      expect(screen.getByTestId('submit-button')).toBeEnabled(),
    );
    return (author: Author) => rerender(withAuthor(author));
  }

  async function submit() {
    const button = screen.getByTestId('submit-button');
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    return mockSubmit.mock.calls[0][0];
  }

  beforeEach(() => {
    jest.resetAllMocks();
    mockSubmit.mockResolvedValue();
  });

  it('submits the author of the renewed sign-in', async () => {
    const signIn = await openForm();
    signIn(married);

    expect(await submit()).toMatchObject({
      repoDirName: 'my-course',
      ...married,
    });
  });

  it('asks for an author after the sign-in ended', async () => {
    const signIn = await openForm();
    signIn(nobody);

    await waitFor(() =>
      expect(screen.getByTestId('submit-button')).toBeDisabled(),
    );
    fireEvent.click(screen.getByText(/Git Credentials/));
    expect(await screen.findByTestId('field-authorName')).toHaveValue('');
    expect(screen.getByTestId('field-authorEmail')).toHaveValue('');
    expect(screen.getByTestId('field-repoDirName')).toHaveValue('my-course');
  });

  it('keeps a typed author and follows the sign-in for the rest', async () => {
    const signIn = await openForm();
    fireEvent.click(screen.getByText(/Git Credentials/));
    fireEvent.change(await screen.findByTestId('field-authorName'), {
      target: { value: 'Pen Name' },
    });
    signIn(married);

    expect(await submit()).toMatchObject({
      authorName: 'Pen Name',
      authorEmail: married.authorEmail,
    });
  });
});
