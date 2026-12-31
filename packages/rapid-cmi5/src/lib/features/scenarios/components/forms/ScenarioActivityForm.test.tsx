import '@testing-library/jest-dom';
import { ThemeProvider } from '@mui/material/styles';
import { NotificationsProvider } from '@toolpad/core';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { FormCrudType, lightTheme } from '@rapid-cmi5/ui';
import {
  MoveOnCriteriaEnum,
  RC5ActivityTypeEnum,
  ScenarioContent,
} from '@rapid-cmi5/cmi5-build-common';
import { ScenarioActivityForm } from './ScenarioActivityForm';

const classIdRequired = /Class ID/;

const renderForm = ({
  crudType = FormCrudType.edit,
  defaultFormData = {},
  onSave = jest.fn(),
}: {
  crudType?: FormCrudType;
  defaultFormData?: Partial<ScenarioContent>;
  onSave?: (activity: RC5ActivityTypeEnum, data: ScenarioContent) => void;
} = {}) =>
  render(
    <ThemeProvider theme={lightTheme}>
      <NotificationsProvider>
        <ScenarioActivityForm
          crudType={crudType}
          defaultFormData={{
            uuid: '',
            name: '',
            moveOnCriteria: MoveOnCriteriaEnum.Completed,
            ...defaultFormData,
          }}
          directiveName="scenario"
          onSave={onSave}
        />
      </NotificationsProvider>
    </ThemeProvider>,
  );

const classIdField = () =>
  screen.findByRole('textbox', { name: classIdRequired });

describe('the scenario activity form', () => {
  it('warns about a stored invalid class ID when Class is selected', async () => {
    renderForm({
      defaultFormData: { promptClass: false, defaultClassId: 'not valid!' },
    });

    fireEvent.click(
      await screen.findByRole('button', { name: 'Select Class' }),
    );

    const field = await classIdField();
    expect(field).toHaveValue('not valid!');
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'true'));

    fireEvent.change(field, { target: { value: 'class-a' } });
    await waitFor(() => expect(field).toHaveAttribute('aria-invalid', 'false'));
  });

  it('saves a class deployment with the class id the author entered', async () => {
    const onSave = jest.fn();
    renderForm({ onSave });

    fireEvent.click(
      await screen.findByRole('button', { name: 'Select Class' }),
    );
    fireEvent.change(await classIdField(), { target: { value: 'class-a' } });

    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 5000 });
    expect(onSave.mock.lastCall).toEqual([
      RC5ActivityTypeEnum.scenario,
      expect.objectContaining({ promptClass: true, defaultClassId: 'class-a' }),
    ]);
  });

  it('asks for a class id that was erased, and still saves the form', async () => {
    const onSave = jest.fn();
    renderForm({
      onSave,
      defaultFormData: { promptClass: true, defaultClassId: 'class-a' },
    });

    const field = await classIdField();
    fireEvent.change(field, { target: { value: '' } });
    fireEvent.blur(field);

    expect(await screen.findByText('Enter a class ID')).toBeVisible();
    await waitFor(() => expect(onSave).toHaveBeenCalled(), { timeout: 5000 });
    expect(onSave.mock.lastCall?.[1]).toMatchObject({ defaultClassId: '' });
  });

  it('lets a viewer read a class deployment without changing it', async () => {
    renderForm({
      crudType: FormCrudType.view,
      defaultFormData: { promptClass: true, defaultClassId: 'class-a' },
    });

    expect(await classIdField()).toHaveValue('class-a');
    expect(await classIdField()).toHaveAttribute('readonly');
    for (const name of ['Select One person', 'Select Team']) {
      expect(screen.getByRole('button', { name })).toBeDisabled();
    }
  });
});

it('shows the selected lab mode and keeps completion in settings', async () => {
  const saved: [RC5ActivityTypeEnum, ScenarioContent][] = [];
  renderForm({
    onSave: (activity, data) => saved.push([activity, data]),
    defaultFormData: {
      promptClass: false,
      name: 'Dispatch desk',
      uuid: '123e4567-e89b-42d3-a456-426614174000',
    },
  });
  const toggle = await screen.findByRole('button', { name: 'Lab settings' });
  expect(screen.getByText('Lab · One person')).toBeVisible();
  expect(
    screen.queryByRole('combobox', { name: /Move On Criteria/ }),
  ).toBeNull();
  fireEvent.click(toggle);
  expect(
    screen.getByRole('combobox', { name: /Move On Criteria/ }),
  ).toBeVisible();
  expect(
    screen.getByRole('button', { name: 'Toggle LRS details' }),
  ).toBeVisible();
  fireEvent.click(toggle);
  expect(screen.getByRole('textbox', { name: /Lab name/ })).toHaveValue(
    'Dispatch desk',
  );
  expect(saved).toHaveLength(0);
  fireEvent.click(screen.getByRole('button', { name: 'Select Team' }));
  expect(screen.getByText('Lab · Team')).toBeVisible();
  await waitFor(() => expect(saved.length).toBeGreaterThan(0), {
    timeout: 5000,
  });
  expect(saved[saved.length - 1]).toEqual([
    RC5ActivityTypeEnum.consoles,
    expect.objectContaining({
      name: 'Dispatch desk',
      uuid: '123e4567-e89b-42d3-a456-426614174000',
    }),
  ]);
  expect(saved[saved.length - 1]?.[1]).not.toHaveProperty('promptClass');
});

it('describes a class lab without covering the fields', async () => {
  renderForm();
  fireEvent.click(await screen.findByTestId('scenario-type-class'));
  expect(screen.getByText('Lab · Class')).toBeVisible();
  expect(
    screen.getByText(/Students enter the class ID at launch/),
  ).toBeVisible();
  expect(await classIdField()).toBeVisible();
});

it('checks only the class field that the author left, then checks all fields on submit', async () => {
  renderForm();
  await act(async () => {
    fireEvent.click(await screen.findByTestId('scenario-type-class'));
  });
  const field = await classIdField();
  const uuid = screen.getByRole('textbox', { name: /Lab UUID/ });
  expect(field).toHaveAttribute('aria-invalid', 'false');
  expect(uuid).toHaveAttribute('aria-invalid', 'false');
  fireEvent.blur(field);
  expect(await screen.findByText('Enter a class ID')).toBeVisible();
  expect(uuid).toHaveAttribute('aria-invalid', 'false');
  fireEvent.submit(screen.getByTestId('form'));
  await waitFor(() => expect(uuid).toHaveAttribute('aria-invalid', 'true'));
});

it('shows stored invalid lab and class IDs on open and clears the warnings after correction', async () => {
  renderForm({
    defaultFormData: {
      promptClass: true,
      uuid: 'not-a-uuid',
      defaultClassId: 'my class!',
    },
  });
  expect(await screen.findByText('Must be a valid UUID')).toBeVisible();
  expect(
    screen.getByText(/Class ID must start and end with a letter or number/),
  ).toBeVisible();
  const uuid = screen.getByTestId('field-uuid');
  const field = await classIdField();
  fireEvent.change(field, { target: { value: 'class-a' } });
  fireEvent.change(uuid, {
    target: { value: '123e4567-e89b-42d3-a456-426614174000' },
  });
  await waitFor(() => {
    expect(field).toHaveAttribute('aria-invalid', 'false');
    expect(uuid).toHaveAttribute('aria-invalid', 'false');
  });
});
it('uses lab names in manual setup', async () => {
  renderForm({ defaultFormData: { promptClass: true } });
  expect(
    await screen.findByText('Enter the lab name and UUID from RangeOS.'),
  ).toBeVisible();
  expect(screen.getByRole('textbox', { name: /Lab name/ })).toBeVisible();
  expect(screen.getByRole('textbox', { name: /Lab UUID/ })).toBeVisible();
});
