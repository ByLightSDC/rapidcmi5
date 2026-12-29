import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material/styles';
import { NotificationsProvider } from '@toolpad/core';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import {
  FormControlTextField,
  FormControlUIProvider,
  lightTheme,
  MiniForm,
  NAME_GROUP,
} from '@rapid-cmi5/ui';
import { useRef } from 'react';
import type { UseFormReturn } from 'react-hook-form';
import * as yup from 'yup';
import {
  type TypedAuthor,
  typedFields,
  useProposedAuthor,
} from './useProposedAuthor';

const mockSubmit = jest.fn<Promise<void>, [object, string[]]>();

const ann = { authorName: 'ann author', authorEmail: 'ann@example.com' };
const married = { authorName: 'ann married', authorEmail: 'ann@example.org' };
const nobody = { authorName: '', authorEmail: '' };

type Author = typeof ann;

const labels = {
  repoDirName: 'New Project Name',
  authorName: 'Author Name',
  authorEmail: 'Email',
};
const validationSchema = yup.object().shape({
  repoDirName: NAME_GROUP,
  authorName: NAME_GROUP,
  authorEmail: NAME_GROUP,
});

function Fields({
  author,
  form,
  typed,
}: {
  author: Author;
  form: UseFormReturn;
  typed: React.MutableRefObject<TypedAuthor>;
}) {
  useProposedAuthor(form, author, typed);
  return Object.entries(labels).map(([name, label]) => (
    <FormControlTextField
      key={name}
      control={form.control}
      name={name}
      label={label}
      required
      readOnly={false}
    />
  ));
}

function Form({ author }: { author: Author }) {
  const typed = useRef<TypedAuthor>({});
  return (
    <FormControlUIProvider>
      <MiniForm
        dataCache={{ repoDirName: '', ...author, ...typed.current }}
        doAction={(project: object) =>
          mockSubmit(project, typedFields(typed.current))
        }
        formTitle="Project"
        getFormFields={(form) => (
          <Fields author={author} form={form} typed={typed} />
        )}
        instructions=""
        submitButtonText="Create"
        failToasterMessage="Failed"
        successToasterMessage="Created"
        onClose={jest.fn()}
        onCancel={jest.fn()}
        onResponse={jest.fn()}
        validationSchema={validationSchema}
      />
    </FormControlUIProvider>
  );
}

describe('a form with a proposed author', () => {
  const withAuthor = (author: Author) => (
    <ThemeProvider theme={lightTheme}>
      <NotificationsProvider>
        <Form author={author} />
      </NotificationsProvider>
    </ThemeProvider>
  );

  async function typeProjectName() {
    fireEvent.change(
      await screen.findByRole('textbox', { name: /New Project Name/ }),
      { target: { value: 'my-course' } },
    );
    await waitFor(() =>
      expect(screen.getByTestId('submit-button')).toBeEnabled(),
    );
  }

  /** Opens the form for Ann, who then types a project name. */
  async function openForm() {
    const { rerender } = render(withAuthor(ann));
    await typeProjectName();
    return (author: Author) => rerender(withAuthor(author));
  }

  async function typeAuthor(field: keyof Author, ...values: string[]) {
    const input = await screen.findByTestId(`field-${field}`);
    for (const value of values) fireEvent.change(input, { target: { value } });
  }

  async function submit() {
    const button = screen.getByTestId('submit-button');
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    await waitFor(() => expect(mockSubmit).toHaveBeenCalledTimes(1));
    const [project, typed] = mockSubmit.mock.calls[0];
    return { ...project, typed };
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
      typed: [],
    });
  });

  it('asks for an author after the sign-in ended', async () => {
    const signIn = await openForm();
    signIn(nobody);

    await waitFor(() =>
      expect(screen.getByTestId('submit-button')).toBeDisabled(),
    );
    expect(await screen.findByTestId('field-authorName')).toHaveValue('');
    expect(screen.getByTestId('field-authorEmail')).toHaveValue('');
    expect(screen.getByTestId('field-repoDirName')).toHaveValue('my-course');
  });

  it('keeps a typed author and follows the sign-in for the rest', async () => {
    const signIn = await openForm();
    await typeAuthor('authorName', 'Pen Name');
    signIn(married);

    expect(await submit()).toMatchObject({
      authorName: 'Pen Name',
      authorEmail: married.authorEmail,
      typed: ['authorName'],
    });
  });

  it('keeps a typed value that a later sign-in proposes too', async () => {
    const signIn = await openForm();
    await typeAuthor('authorEmail', married.authorEmail);
    signIn(married);
    signIn(nobody);

    expect(screen.getByTestId('field-authorEmail')).toHaveValue(
      married.authorEmail,
    );
    expect(screen.getByTestId('field-authorName')).toHaveValue('');
    await typeAuthor('authorName', 'Pen Name');
    expect(await submit()).toMatchObject({
      authorName: 'Pen Name',
      authorEmail: married.authorEmail,
      typed: expect.arrayContaining(['authorName', 'authorEmail']),
    });
  });

  it('keeps a typed value that an earlier sign-in proposed', async () => {
    // Nothing else is typed, so the form counts as unchanged.
    const { rerender } = render(withAuthor(ann));
    await typeAuthor('authorEmail', 'other', ann.authorEmail);
    rerender(withAuthor(married));

    await waitFor(() =>
      expect(screen.getByTestId('field-authorName')).toHaveValue(
        married.authorName,
      ),
    );
    await typeProjectName();
    expect(await submit()).toMatchObject({
      authorName: married.authorName,
      authorEmail: ann.authorEmail,
      typed: ['authorEmail'],
    });
  });
});
