import { EditorProps } from '@monaco-editor/react';
import { FieldValues, useForm } from 'react-hook-form';
import { render, screen, within } from '@testing-library/react';
import { FormControlMonacoField } from './FormControlCodeField';

// The real editor needs a browser. It takes the name of its text area from the
// same option, and it has a name of its own when the option is not set.
jest.mock('@monaco-editor/react', () => ({
  Editor: ({ options, value }: EditorProps) => (
    <textarea
      aria-label={options?.ariaLabel ?? 'Editor content'}
      defaultValue={value}
    />
  ),
}));

function CodeForm({ title, label }: { title: string; label?: string }) {
  const { control } = useForm<FieldValues>({
    defaultValues: { student: `${title} answer`, evaluator: `${title} check` },
  });
  return (
    <form aria-label={title}>
      <FormControlMonacoField control={control} name="student" label={label} />
      <FormControlMonacoField
        control={control}
        name="evaluator"
        label="Evaluator"
      />
    </form>
  );
}

const editor = (form: string, name: string) =>
  within(
    screen.getByRole('form', { name: form }),
  ).getByRole<HTMLTextAreaElement>('textbox', { name });

describe('FormControlMonacoField', () => {
  it('names each code editor with its own label', () => {
    render(
      <>
        <CodeForm title="First" label="Student Code" />
        <CodeForm title="Second" label="Learner Code" />
      </>,
    );

    expect(editor('First', 'Student Code').value).toBe('First answer');
    expect(editor('First', 'Evaluator').value).toBe('First check');
    expect(editor('Second', 'Learner Code').value).toBe('Second answer');
    expect(editor('Second', 'Evaluator').value).toBe('Second check');
  });

  it('leaves the name of the editor alone without a label', () => {
    render(<CodeForm title="First" />);

    expect(editor('First', 'Editor content').value).toBe('First answer');
  });
});
