import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material/styles';
import { NotificationsProvider } from '@toolpad/core';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { defaultCloneRepoData, lightTheme } from '@rapid-cmi5/ui';
import { CreateLocalRepoType } from '../../../../state/dialogs/CourseBuilderApiTypes';
import { createLocalRepoModalId } from '../../../../state/dialogs/constants';
import { CreateLocalRepoForm } from './CreateLocalRepoForm';

const mockCreate = jest.fn<Promise<void>, [CreateLocalRepoType]>();

// The real context module loads the whole editor, and the form only needs the create action.
jest.mock('../../../../state/session/GitContext', () => ({
  GitContext: jest.requireActual('react').createContext({
    handleCreateLocalRepo: (req: CreateLocalRepoType) => mockCreate(req),
  }),
}));

const renderForm = (data: Partial<CreateLocalRepoType> = {}) =>
  render(
    <ThemeProvider theme={lightTheme}>
      <NotificationsProvider>
        <CreateLocalRepoForm
          defaultData={{
            ...defaultCloneRepoData,
            repoRemoteUrl: '',
            authorName: 'Ada Lovelace',
            authorEmail: 'ada@example.com',
            ...data,
          }}
          modalObj={{ type: createLocalRepoModalId, id: null, name: null }}
          handleCloseModal={jest.fn()}
          handleModalAction={jest.fn()}
        />
      </NotificationsProvider>
    </ThemeProvider>,
  );

const textbox = (name: RegExp) => screen.findByRole('textbox', { name });

const openCredentials = async () => {
  fireEvent.click(await screen.findByText(/Git Credentials/));
};

const enter = async (name: RegExp, value: string) => {
  fireEvent.change(await textbox(name), { target: { value } });
};

describe('the create project form', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    mockCreate.mockResolvedValue();
  });

  it('names the project after the remote repository the author enters', async () => {
    renderForm();
    await openCredentials();

    await enter(/Remote Repository URL/, 'https://example.com/group/demo.git');

    await waitFor(async () =>
      expect(await textbox(/New Project Name/)).toHaveValue('demo'),
    );
  });

  it('keeps a project name the author typed before the remote URL', async () => {
    renderForm();
    await enter(/New Project Name/, 'my-course');
    await openCredentials();

    await enter(/Remote Repository URL/, 'https://example.com/group/demo.git');

    expect(await textbox(/New Project Name/)).toHaveValue('my-course');
  });

  it('keeps focus in the name field while the author types', async () => {
    renderForm();
    const input = await textbox(/New Project Name/);
    input.focus();

    let typed = '';
    for (const key of 'course') {
      typed += key;
      fireEvent.change(input, { target: { value: typed } });
    }

    expect(input).toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(input).toHaveValue('course');
  });

  it('marks the credentials while a required author field is empty', async () => {
    renderForm({ authorName: '' });
    await openCredentials();
    const header = () => {
      const row = screen.getByText(/Git Credentials/).parentElement;
      if (!row) throw new Error('The credentials header is missing');
      return within(row);
    };

    await enter(/Author Name/, 'x');
    await enter(/Author Name/, '');
    await waitFor(() =>
      expect(header().getByTestId('ReportProblemIcon')).toBeInTheDocument(),
    );

    await enter(/Author Name/, 'Ada Lovelace');
    await waitFor(() =>
      expect(header().getByTestId('CheckIcon')).toBeInTheDocument(),
    );
    expect(header().queryByTestId('ReportProblemIcon')).not.toBeInTheDocument();
  });

  it('creates the project with the name taken from the remote URL', async () => {
    renderForm();
    await openCredentials();
    await enter(/Remote Repository URL/, 'https://example.com/group/demo.git');
    await waitFor(async () =>
      expect(await textbox(/New Project Name/)).toHaveValue('demo'),
    );

    const submit = screen.getByTestId('submit-button');
    await waitFor(() => expect(submit).toBeEnabled());
    fireEvent.click(submit);

    await waitFor(() => expect(mockCreate).toHaveBeenCalledTimes(1));
    expect(mockCreate.mock.calls[0][0]).toMatchObject({
      repoDirName: 'demo',
      repoRemoteUrl: 'https://example.com/group/demo.git',
      authorName: 'Ada Lovelace',
    });
  });
});
