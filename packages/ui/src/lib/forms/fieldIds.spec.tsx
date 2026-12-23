import { FieldValues, useForm } from 'react-hook-form';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import MenuItem from '@mui/material/MenuItem';
import { FormControlCheckboxField } from './FormControlCheckboxField';
import { FormControlDateDisplay } from './FormControlDateDisplay';
import { FormControlIntegerField } from './FormControlIntegerField';
import { FormControlPassword } from './FormControlPassword';
import { FormControlSelectField } from './FormControlSelectField';
import { FormControlTextField } from './FormControlTextField';
import { ReadOnlyTextField } from './ReadOnlyTextField';

type FormProps = { title: string; level: string };

/** Every field of the folder, with a hint that names the form it is in. */
function AllFieldsForm({ title, level }: FormProps) {
  const { control, setValue, trigger, watch } = useForm<FieldValues>({
    defaultValues: {
      topic: title,
      code: title,
      minutes: 5,
      phrase: title,
      level,
      public: false,
      created: '2024-01-02T03:04:05Z',
    },
  });
  const helperText = `Hint of ${title}`;
  return (
    <form aria-label={title}>
      <FormControlTextField
        control={control}
        name="topic"
        label="Topic"
        helperText={helperText}
      />
      <FormControlTextField
        control={control}
        name="code"
        label="Code"
        helperText={helperText}
        readOnly
        disabled={false}
      />
      <FormControlIntegerField
        control={control}
        name="minutes"
        label="Minutes"
        helperText={helperText}
        setValue={setValue}
        trigger={trigger}
        watch={watch}
      />
      <FormControlPassword
        control={control}
        name="phrase"
        label="Phrase"
        helperText={helperText}
      />
      <FormControlSelectField
        control={control}
        name="level"
        label="Level"
        helperText={helperText}
      >
        {['Easy', 'Hard'].map((item) => (
          <MenuItem key={item} value={item}>
            {item}
          </MenuItem>
        ))}
      </FormControlSelectField>
      <FormControlCheckboxField
        control={control}
        name="public"
        label="Public"
      />
      <FormControlDateDisplay
        control={control}
        name="created"
        label="Created"
        textFieldProps={{ disabled: false, helperText }}
      />
    </form>
  );
}

const inForm = (name: string) => within(screen.getByRole('form', { name }));

const repeatedIds = () => {
  const ids = Array.from(document.querySelectorAll('[id]'), ({ id }) => id);
  return ids.filter((id, index) => ids.indexOf(id) !== index);
};

// Two quizzes on one slide have fields with the same names.
describe('fields with the same name in two forms', () => {
  beforeEach(() => {
    render(
      <>
        <AllFieldsForm title="First" level="Easy" />
        <AllFieldsForm title="Second" level="Hard" />
      </>,
    );
  });

  it('have no repeated id', () => {
    expect(repeatedIds()).toEqual([]);
  });

  describe.each([
    ['First', 'Easy'],
    ['Second', 'Hard'],
  ])('in the %s form', (title, level) => {
    it.each([
      ['textbox', 'Topic', 'topic'],
      ['textbox', 'Code', 'code'],
      ['spinbutton', 'Minutes', 'minutes'],
      ['textbox', 'Created', 'created'],
    ])('names and describes the %s %s', async (role, name, fieldName) => {
      const field = inForm(title).getByRole<HTMLInputElement>(role, {
        name,
        description: `Hint of ${title}`,
      });
      expect(field.name).toBe(fieldName);

      await userEvent.click(
        inForm(title).getByText(name, { selector: 'label' }),
      );
      expect(document.activeElement).toBe(field);
    });

    // A password input has no role, so it is found by its label.
    it('names and describes the password', async () => {
      const field = inForm(title).getByLabelText<HTMLInputElement>('Phrase', {
        selector: 'input',
      });
      const hint = document.getElementById(
        field.getAttribute('aria-describedby') ?? '',
      );
      expect(field.value).toBe(title);
      expect(hint?.textContent).toBe(`Hint of ${title}`);

      await userEvent.click(
        inForm(title).getByText('Phrase', { selector: 'label' }),
      );
      expect(document.activeElement).toBe(field);
    });

    it('names and describes the select', async () => {
      const field = inForm(title).getByRole('combobox', {
        name: 'Level',
        description: `Hint of ${title}`,
      });
      expect(field.textContent).toBe(level);

      await userEvent.click(
        inForm(title).getByText('Level', { selector: 'label' }),
      );
      expect(document.activeElement).toBe(field);
    });

    it('names the checkbox', () => {
      const field = inForm(title).getByRole<HTMLInputElement>('checkbox', {
        name: 'Public',
      });
      expect(field.name).toBe('public');
    });
  });
});

function FieldsWithCallerIds() {
  const { control } = useForm<FieldValues>();
  return (
    <>
      <FormControlPassword
        control={control}
        name="phrase"
        label="Phrase"
        props={{ id: 'my-phrase' }}
      />
      <FormControlCheckboxField
        control={control}
        name="public"
        label="Public"
        checkboxProps={{ id: 'my-public' }}
      />
      <FormControlDateDisplay
        control={control}
        name="created"
        label="Created"
        textFieldProps={{ id: 'my-created' }}
      />
      <ReadOnlyTextField
        fieldName="code"
        fieldLabel="Code"
        props={{ id: 'my-code' }}
      />
    </>
  );
}

it.each([
  ['Phrase', 'my-phrase'],
  ['Public', 'my-public'],
  ['Created', 'my-created'],
  ['Code', 'my-code'],
])('gives the %s field the id that its caller passes', (label, id) => {
  render(<FieldsWithCallerIds />);

  expect(screen.getByLabelText(label, { selector: 'input' }).id).toBe(id);
});
