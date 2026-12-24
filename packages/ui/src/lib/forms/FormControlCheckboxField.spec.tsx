import { ComponentProps } from 'react';
import { FieldValues, useForm } from 'react-hook-form';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FormControlCheckboxField } from './FormControlCheckboxField';

type FieldProps = Omit<
  ComponentProps<typeof FormControlCheckboxField>,
  'control' | 'name'
>;

function CheckboxForm({
  title = 'Question',
  ...fieldProps
}: FieldProps & { title?: string }) {
  const { control, watch } = useForm<FieldValues>({
    defaultValues: { public: false },
  });
  return (
    <form aria-label={title}>
      <FormControlCheckboxField
        control={control}
        name="public"
        label="Public"
        {...fieldProps}
      />
      <output>{watch('public') ? 'shared' : 'private'}</output>
    </form>
  );
}

const checkbox = (options?: { name: string }) =>
  screen.getByRole<HTMLInputElement>('checkbox', options);
const formValue = () => screen.getByRole('status').textContent;

describe('FormControlCheckboxField', () => {
  it('names the checkbox itself with its label', () => {
    render(<CheckboxForm infoText="Other authors can use it." />);

    expect(checkbox({ name: 'Public' })).toBe(checkbox());
  });

  it('changes the form value when the label text is clicked', async () => {
    const onChange = jest.fn();
    render(<CheckboxForm onChange={onChange} />);

    await userEvent.click(screen.getByText('Public'));
    expect(checkbox().checked).toBe(true);
    expect(formValue()).toBe('shared');
    expect(onChange).toHaveBeenCalledTimes(1);

    await userEvent.click(screen.getByText('Public'));
    expect(checkbox().checked).toBe(false);
    expect(formValue()).toBe('private');
  });

  it('changes the form value once when the checkbox is clicked', async () => {
    const onChange = jest.fn();
    render(<CheckboxForm onChange={onChange} />);

    await userEvent.click(checkbox());

    expect(checkbox().checked).toBe(true);
    expect(formValue()).toBe('shared');
    expect(onChange).toHaveBeenCalledTimes(1);
  });

  // Two quizzes on one slide have fields with the same names.
  it('changes only its own form when another form has the same field', async () => {
    render(
      <>
        <CheckboxForm title="First" />
        <CheckboxForm title="Second" />
      </>,
    );
    const inForm = (name: string) => within(screen.getByRole('form', { name }));

    await userEvent.click(inForm('Second').getByText('Public'));

    expect(inForm('First').getByRole('status').textContent).toBe('private');
    expect(inForm('Second').getByRole('status').textContent).toBe('shared');
  });

  it('keeps its value while it is disabled', async () => {
    render(<CheckboxForm checkboxProps={{ disabled: true }} />);

    await userEvent.click(screen.getByText('Public'));

    expect(checkbox().disabled).toBe(true);
    expect(checkbox().checked).toBe(false);
    expect(formValue()).toBe('private');
  });

  it('shows its error and can still be changed', async () => {
    render(<CheckboxForm error="Choose who can see it" />);

    const message = screen.getByText('Choose who can see it');
    expect(message.classList.contains('Mui-error')).toBe(true);
    await userEvent.click(checkbox());

    expect(checkbox().checked).toBe(true);
    expect(formValue()).toBe('shared');
  });
});
