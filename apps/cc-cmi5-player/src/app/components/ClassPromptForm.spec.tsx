import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { UseFormReturn, FormState } from 'react-hook-form';
import type { AnyObjectSchema } from 'yup';
import { FormCrudType } from '@rapid-cmi5/ui';
import ClassPromptForm from './ClassPromptForm';

jest.mock('@rapid-cmi5/range-data-access', () => ({
  Topic: { ClassEntry: 'class' },
}));

// Use the shared form's validation setup without its routing or submission.
jest.mock('@rapid-cmi5/ui', () => {
  const lib = '../../../../../packages/ui/src/lib';
  const { useForm } = jest.requireActual('react-hook-form');
  const { yupResolver } = jest.requireActual('@hookform/resolvers/yup');
  return {
    FormCrudType: { create: 'create', view: 'view' },
    NAME_GROUP: jest.requireActual(lib + '/validation/validation').NAME_GROUP,
    FormControlTextField: jest.requireActual(
      lib + '/forms/FormControlTextField',
    ).FormControlTextField,
    SharedFormWithProvider: function Form({
      getFormFields,
      validationSchema,
      defaultPostData,
    }: {
      getFormFields: (
        methods: UseFormReturn,
        state: FormState<Record<string, string>>,
      ) => ReactNode;
      validationSchema: AnyObjectSchema;
      defaultPostData: { classId: string };
    }) {
      const methods = useForm({
        mode: 'all',
        resolver: yupResolver(validationSchema),
        defaultValues: defaultPostData,
      });
      return getFormFields(methods, methods.formState);
    },
  };
});

it('explains an invalid class ID until the learner corrects it', async () => {
  render(<ClassPromptForm crudType={FormCrudType.create} />);
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'X'.repeat(101) } });
  expect(await screen.findByText(/100 character limit/)).toBeTruthy();
  expect(input.getAttribute('aria-invalid')).toBe('true');
  fireEvent.change(input, { target: { value: 'Class 1' } });
  await waitFor(() =>
    expect(screen.queryByText(/100 character limit/)).toBeNull(),
  );
  expect(input.getAttribute('aria-invalid')).toBe('false');
});
