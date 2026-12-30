import { ReactElement } from 'react';
import { FieldValues, useForm } from 'react-hook-form';
import { Provider } from 'react-redux';
import { configureStore } from '@reduxjs/toolkit';
import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Box from '@mui/material/Box';
import {
  CardActionArea,
  Checkbox,
  Radio,
  Slider,
  Switch,
  Tab,
} from '@mui/material';
import MenuItem from '@mui/material/MenuItem';
import { Theme, ThemeProvider } from '@mui/material/styles';
import {
  hoverOver,
  outlineContrast,
  parseColour,
  textColour,
  textContrast,
} from '../../test/paintedColours';
import { OverflowTypography } from '../data-display/OverflowTypography';
import { LoadingUi } from '../indicators/Loading';
import {
  ButtonModalCancelUi,
  ButtonModalMainUi,
  ButtonModalMinorUi,
} from '../inputs/buttons/buttonsmodal';
import { FileUpload } from '../inputs/file-upload/FileUpload';
import {
  ComboBoxSelectorUi,
  SelectorMainUi,
} from '../inputs/selectors/selectors';
import { TextFieldMainUi } from '../inputs/textfields/textfields';
import { DynamicModal } from '../modals/DynamicModal';
import { ModalDialog } from '../modals/ModalDialog';
import { StepperUi } from '../navigation/stepper/Stepper';
import { commonAppSlice } from '../redux/commonAppReducer';
import { lightTheme } from '../styles/muiTheme';
import { darkTheme } from '../styles/muiThemeDark';
import { createProductTheme } from '../styles/theme';
import {
  ButtonCopyText,
  ButtonLoadingUi,
  ButtonMainUi,
  ButtonMinorUi,
  ButtonSelectUi,
} from '../utility/buttons';
import { Form } from './Form';
import { FormControlIntegerField } from './FormControlIntegerField';
import { FormControlPassword } from './FormControlPassword';
import { FormControlSelectField } from './FormControlSelectField';
import { FormControlTextField } from './FormControlTextField';
import { DelimStyle, FormFieldArray } from './FormFieldArray';

const themes: [string, Theme][] = [
  ['shared light', lightTheme],
  ['shared dark', darkTheme],
  ['product light', createProductTheme('light')],
  ['product dark', createProductTheme('dark')],
];

type FieldState = { error?: boolean; disabled?: boolean };

function Fields({ error = false, disabled = false }: FieldState) {
  const { control, setValue, trigger, watch } = useForm<FieldValues>({
    defaultValues: { name: 'Intro', level: 'easy', phrase: 'text', minutes: 5 },
  });
  const shared = { control, error, helperText: error ? 'Check this' : '' };
  return (
    <>
      <FormControlTextField
        {...shared}
        name="name"
        label="Name"
        readOnly={disabled}
      />
      <FormControlSelectField
        {...shared}
        name="level"
        label="Level"
        shouldDisableSelection={disabled}
      >
        {[
          <MenuItem key="easy" value="easy">
            Easy
          </MenuItem>,
        ]}
      </FormControlSelectField>
      <FormControlPassword
        {...shared}
        name="phrase"
        label="Phrase"
        readOnly={disabled}
        props={{ disabled }}
      />
      <FormControlIntegerField
        {...shared}
        name="minutes"
        label="Minutes"
        readOnly={disabled}
        setValue={setValue}
        trigger={trigger}
        watch={watch}
      />
      <TextFieldMainUi
        {...{ error, disabled }}
        id="filter"
        label="Filter"
        defaultValue="Slide"
        helperText={shared.helperText}
      />
      <SelectorMainUi
        id="block"
        label="Block"
        defaultValue="Tabs"
        options={['Tabs']}
        disabled={disabled}
        errorMessage={shared.helperText}
      />
      {!disabled && (
        <ComboBoxSelectorUi
          id="image"
          label="Image"
          defaultValue="map.png"
          options={['map.png']}
          error={error}
          helperText={shared.helperText}
        />
      )}
    </>
  );
}

const store = configureStore({
  reducer: { commonApp: commonAppSlice.reducer },
});

function ListField() {
  const formMethods = useForm<FieldValues>({
    defaultValues: { tags: ['network', 'security'] },
  });
  return (
    <FormFieldArray
      allowSingleItemView
      arrayFieldName="tags"
      defaultValues=""
      delimStyle={DelimStyle.Box}
      errors={{ tags: { message: 'Remove one tag.' } }}
      formMethods={formMethods}
      title="Tags"
    />
  );
}

/** Every value, label and helper text of the rendered fields. */
function fieldTexts() {
  const texts = document.querySelectorAll(
    '.MuiInputBase-input, .MuiInputLabel-root, .MuiFormHelperText-root',
  );
  return Array.from(texts).filter(
    (element) =>
      element.textContent ||
      (element instanceof HTMLInputElement && element.value),
  );
}

describe.each(themes)('the shared controls in the %s theme', (_name, theme) => {
  const page = theme.palette.background.default;
  const show = (ui: ReactElement) =>
    render(
      <ThemeProvider theme={theme}>
        <Box sx={{ color: 'text.primary' }}>{ui}</Box>
      </ThemeProvider>,
    );

  it.each<[string, FieldState, number]>([
    ['editable', {}, 14],
    ['in error', { error: true }, 21],
    ['disabled or read only', { disabled: true }, 12],
  ])(
    'keeps the text of fields that are %s readable',
    (_state, state, count) => {
      show(<Fields {...state} />);
      const texts = fieldTexts();
      expect(texts).toHaveLength(count);
      const inputs = Array.from(
        document.querySelectorAll<HTMLInputElement>('input.MuiInputBase-input'),
      );
      const lists = screen.getAllByRole('combobox');
      const isLocked = Boolean(state.disabled);
      expect(inputs.map((input) => input.disabled || input.readOnly)).toEqual(
        inputs.map(() => isLocked),
      );
      expect(
        lists.map((list) => list.getAttribute('aria-disabled') === 'true'),
      ).toEqual(lists.map(() => isLocked));
      texts.forEach((text) =>
        expect(textContrast(text, page)).toBeGreaterThanOrEqual(4.5),
      );
    },
  );

  it('outlines an editable field', () => {
    show(<TextFieldMainUi id="filter" label="Filter" />);
    const outline = document.querySelector('fieldset');
    if (!outline) throw new Error('The field has no outline.');
    expect(outlineContrast(outline, page)).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ['main', <ButtonMainUi>Go</ButtonMainUi>],
    ['main, disabled', <ButtonMainUi disabled>Go</ButtonMainUi>],
    ['select', <ButtonSelectUi>Go</ButtonSelectUi>],
    ['select, disabled', <ButtonSelectUi disabled>Go</ButtonSelectUi>],
    ['minor', <ButtonMinorUi>Go</ButtonMinorUi>],
    ['minor with a tooltip', <ButtonMinorUi tooltip="Help">Go</ButtonMinorUi>],
    ['dialog main', <ButtonModalMainUi>Go</ButtonModalMainUi>],
    [
      'dialog main, disabled',
      <ButtonModalMainUi disabled>Go</ButtonModalMainUi>,
    ],
    ['dialog minor', <ButtonModalMinorUi>Go</ButtonModalMinorUi>],
    [
      'dialog minor, disabled',
      <ButtonModalMinorUi disabled>Go</ButtonModalMinorUi>,
    ],
    ['dialog cancel', <ButtonModalCancelUi>Go</ButtonModalCancelUi>],
    [
      'dialog cancel, disabled',
      <ButtonModalCancelUi disabled>Go</ButtonModalCancelUi>,
    ],
    ['loading, at rest', <ButtonLoadingUi loading={false}>Go</ButtonLoadingUi>],
    [
      'loading, disabled',
      <ButtonLoadingUi loading={false} disabled>
        Go
      </ButtonLoadingUi>,
    ],
  ])('keeps the label of the %s button readable', async (name, ui) => {
    show(ui);
    const button = screen.getByRole('button', { name: 'Go' });
    const isReadable = () =>
      expect(textContrast(button, page)).toBeGreaterThanOrEqual(4.5);
    isReadable();
    if (name.includes('disabled')) {
      // A disabled button takes no pointer and no focus, so it has no other state.
      expect(button).toHaveProperty('disabled', true);
      expect(getComputedStyle(button).pointerEvents).toBe('none');
      return;
    }
    hoverOver(button);
    isReadable();
    await userEvent.tab();
    expect(document.activeElement).toBe(button);
    isReadable();
    expect(outlineContrast(button, page, 'outline')).toBeGreaterThanOrEqual(3);
  });

  it.each([
    ['card', <CardActionArea>Question</CardActionArea>],
    ['tab', <Tab tabIndex={0} label="Slide" />],
    ['slider', <Slider aria-label="Opacity" />],
  ] as const)(
    'keeps the keyboard ring visible on the %s',
    async (name, control) => {
      show(control);
      await userEvent.tab();
      const focused = document.activeElement?.closest(
        name === 'slider' ? '.MuiSlider-thumb' : '.MuiButtonBase-root',
      );
      if (!focused) throw new Error('Missing focused control');
      expect(outlineContrast(focused, page, 'outline')).toBeGreaterThanOrEqual(
        3,
      );
      if (name !== 'slider') {
        const style = getComputedStyle(focused);
        expect(
          parseFloat(style.outlineOffset) + parseFloat(style.outline),
        ).toBeLessThanOrEqual(0);
      }
    },
  );

  it.each([
    ['checkbox', <Checkbox />],
    ['radio', <Radio />],
    ['switch', <Switch />],
  ] as const)(
    'keeps the keyboard ring on the %s without a ripple',
    async (name, control) => {
      show(control);
      await userEvent.tab();
      const input = screen.getByRole(name === 'radio' ? 'radio' : 'checkbox');
      expect(document.activeElement).toBe(input);
      const button = input.closest('.MuiButtonBase-root');
      if (!button) throw new Error('Missing control around the input');
      expect(outlineContrast(button, page, 'outline')).toBeGreaterThanOrEqual(
        3,
      );
      if (name !== 'checkbox') {
        // A switch and a radio in a result list have no room for an outer ring.
        const style = getComputedStyle(button);
        expect(
          parseFloat(style.outlineOffset) + parseFloat(style.outline),
        ).toBeLessThanOrEqual(0);
      }
      expect(button.querySelector('.MuiTouchRipple-root')).toBeNull();
    },
  );

  it('shows the loading text alone while a button is loading', () => {
    show(<ButtonLoadingUi loadingText="Saving">Create</ButtonLoadingUi>);
    const button = screen.getByRole('button');
    expect(textColour(button)[3]).toBe(0);
    expect(
      textContrast(within(button).getByText('Saving'), page),
    ).toBeGreaterThanOrEqual(4.5);
  });

  it('draws the copy icon in the colour of the text around it', () => {
    show(
      <div style={{ color: theme.palette.primary.contrastText }}>
        <ButtonCopyText name="copy" text="id" />
      </div>,
    );
    expect(textColour(screen.getByTestId('ContentCopyIcon'))).toEqual(
      parseColour(theme.palette.primary.contrastText),
    );
  });

  it.each(['Lab', 'Lab network'])(
    'keeps the id and its copy icon readable in the tooltip of "%s"',
    async (title) => {
      show(<OverflowTypography title={title} uuid="4f1c" />);
      fireEvent.mouseOver(screen.getByText(title));
      const icon = await screen.findByTestId('ContentCopyIcon');
      [screen.getByText('4f1c'), icon].forEach((part) =>
        expect(textContrast(part, page)).toBeGreaterThanOrEqual(4.5),
      );
      hoverOver(icon);
      expect(textContrast(icon, page)).toBeGreaterThanOrEqual(4.5);
    },
  );

  it('keeps the loading message, the stepper and the form headings readable', () => {
    show(
      <>
        <LoadingUi message="Loading" />
        <StepperUi
          title="New course"
          steps={['Details', 'Review']}
          completed={[false, false]}
          disabled={[false, false]}
          activeStep={0}
        />
        <Form
          title="Course"
          subTitle="Draft"
          instructions="Name it."
          formFields={null}
        />
      </>,
    );
    ['Loading', 'New course', 'Details', 'Course', 'Draft', 'Name it.'].forEach(
      (text) =>
        expect(
          textContrast(screen.getByText(text), page),
        ).toBeGreaterThanOrEqual(4.5),
    );
    const spinner = screen.getByRole('progressbar');
    expect(textContrast(spinner, page)).toBeGreaterThanOrEqual(3);
  });

  it('keeps the texts of a list field readable and outlines its box', () => {
    show(
      <Provider store={store}>
        <ListField />
      </Provider>,
    );
    const texts = [
      ...fieldTexts(),
      ...[/^Tags/, 'Remove one tag.', '1', '2'].map((text) =>
        screen.getByText(text),
      ),
    ];
    expect(texts.length).toBeGreaterThanOrEqual(6);
    texts.forEach((text) =>
      expect(textContrast(text, page)).toBeGreaterThanOrEqual(4.5),
    );
    const number = screen.getByText('1').parentElement;
    if (!number) throw new Error('The item number has no box.');
    expect(outlineContrast(number, page)).toBeGreaterThanOrEqual(3);
  });

  it('keeps the texts of the file upload readable and outlines it', () => {
    const { container } = show(<FileUpload testId="file" />);
    const upload = container.firstElementChild?.firstElementChild;
    if (!upload) throw new Error('The upload is missing.');
    expect(outlineContrast(upload, page)).toBeGreaterThanOrEqual(3);
    ['Select File ...', 'No file selected'].forEach((text) =>
      expect(textContrast(screen.getByText(text), page)).toBeGreaterThanOrEqual(
        4.5,
      ),
    );
  });

  it('keeps the texts of a dialog readable and lets a long form scroll', () => {
    show(
      <ModalDialog
        dialogProps={{ open: true }}
        title="Delete"
        message="The lesson goes."
        buttons={['Cancel', 'Remove']}
      />,
    );
    ['Delete', 'The lesson goes.', 'Cancel', 'Remove'].forEach((text) =>
      expect(textContrast(screen.getByText(text), page)).toBeGreaterThanOrEqual(
        4.5,
      ),
    );
    const content = screen.getByText('The lesson goes.').parentElement;
    if (!content) throw new Error('The dialog has no content.');
    expect(getComputedStyle(content).overflowY).toBe('auto');
  });

  it('lets the keyboard select an item in the search results', async () => {
    show(
      <DynamicModal<string>
        open
        onClose={() => undefined}
        onSelect={() => undefined}
        fetchItems={() => ({
          body: { data: ['Router', 'Server'], totalCount: 2, totalPages: 1 },
          error: undefined,
          isPending: false,
        })}
        getItemId={(item) => item}
        renderItem={(item) => <span>{item}</span>}
      />,
    );
    const user = userEvent.setup();
    const search = screen.getByRole('textbox');
    await user.click(search);
    await user.tab();
    expect(document.activeElement).toBe(
      screen.getByRole('radio', { name: 'Router' }),
    );
    await user.keyboard('[Space]');
    expect(screen.getByRole('button', { name: 'Select' })).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('keeps the texts of the selection dialog readable', () => {
    show(
      <DynamicModal<string>
        open
        multiSelect
        onClose={() => undefined}
        onSelect={() => undefined}
        fetchItems={() => ({
          body: { data: ['Router'], totalCount: 60, totalPages: 3 },
          error: undefined,
          isPending: false,
        })}
        getItemId={(item) => item}
        renderItem={(item) => <span>{item}</span>}
      />,
    );
    expect(screen.getByRole('dialog', { name: 'Select Item' })).toBeTruthy();
    ['Select Item', 'Router', '1 / 3', 'Cancel', 'Add 0 items'].forEach(
      (text) =>
        expect(
          textContrast(screen.getByText(text), page),
        ).toBeGreaterThanOrEqual(4.5),
    );

    const result = screen.getByText('Router');
    fireEvent.click(result);
    const add = screen.getByRole('button', { name: 'Add 1 item' });
    [result, add].forEach((part) => {
      hoverOver(part);
      expect(textContrast(part, page)).toBeGreaterThanOrEqual(4.5);
    });
  });
});
